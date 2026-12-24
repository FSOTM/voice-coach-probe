use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
pub type Res<T> = Result<T, String>;

pub fn coach_result(stdout: &[u8]) -> Res<Value> {
    // The WSL login shell can print a banner before the bridge's final JSON line.
    let line = stdout
        .rsplit(|b| *b == b'\n')
        .find(|line| !line.iter().all(u8::is_ascii_whitespace))
        .ok_or("老师未返回内容")?;
    serde_json::from_slice(line).map_err(|_| "未收到可用的回复，请检查 WSL 中的 Codex。".into())
}

fn single_receipt(value: &str) -> bool {
    let mut parts = value.split(':');
    let (Some(pair), Some(started), Some(number), Some(at), Some(digest), None) = (
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
    ) else {
        return false;
    };
    pair.len() == 24
        && pair.bytes().all(|b| b.is_ascii_hexdigit())
        && started == number
        && number.parse::<u64>().is_ok_and(|n| n > 0)
        && at.parse::<u64>().is_ok_and(|n| n > 0)
        && digest.len() == 64
        && digest.bytes().all(|b| b.is_ascii_hexdigit())
}

// Validate v2 scopes before encoding any audio. A tool sees only approved slots
// in this frame. The duration is that of the selected PCM segment, not its file.
fn validate_adaptive(lesson: &Value, sizes: &[usize], automatic: bool) -> Res<()> {
    let invalid = "课堂资料、轨道或片段范围不一致";
    let turn = &lesson["turn"];
    let attached = turn["attached"].as_array().ok_or(invalid)?;
    let tracks = lesson["resources"]["tracks"].as_array().ok_or(invalid)?;
    if !lesson["requestId"]
        .as_str()
        .is_some_and(|s| s.len() == 36 && s.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
        || !lesson["profile"].is_object()
        || !turn["student"].is_string()
        || !lesson["resources"]["pages"]
            .as_array()
            .is_some_and(|p| p.len() <= 32)
        || tracks.len() > 2
        || attached.len() != sizes.len()
        || lesson.get("带练补充").is_some()
        || (automatic && (attached.len() != 1 || attached[0] != "B"))
    {
        return Err(invalid.into());
    }
    for (i, item) in tracks.iter().enumerate() {
        let slot = &item["slot"];
        let duration = item["duration"].as_f64().ok_or(invalid)?;
        if !matches!(slot.as_str(), Some("B" | "A"))
            || tracks[..i].iter().any(|t| t["slot"] == *slot)
            || !(0.1..=120.).contains(&duration)
            || item.get("measurement").is_some_and(|m| {
                !m["duration"]
                    .as_f64()
                    .is_some_and(|d| (d - duration).abs() < 0.001)
            })
        {
            return Err(invalid.into());
        }
    }
    for (i, slot) in attached.iter().enumerate() {
        if attached[..i].contains(slot)
            || !tracks.iter().any(|t| {
                t["slot"] == *slot
                    && t["duration"]
                        .as_f64()
                        .is_some_and(|d| (d * 48000. - sizes[i] as f64).abs() < 1.)
            })
        {
            return Err(invalid.into());
        }
    }
    Ok(())
}

// IPC carries a JSON envelope, then current audio and up to two approved historical takes.
pub fn coach_packet(bytes: &[u8]) -> Res<Value> {
    match reserve_and_pack(bytes, |_| Ok(Some(())))? {
        CoachFrame::Ready(packet, _) => Ok(packet),
        CoachFrame::Stopped => Err("请求已取消".into()),
    }
}

#[derive(Debug)]
pub enum CoachFrame<T> {
    Ready(Value, Option<T>),
    Stopped,
}

/// Register a validated request before allocating or converting audio.
/// None means the student stopped this request before registration.
/// The guard lives through sending; every early return releases it.
pub fn reserve_and_pack<T>(
    bytes: &[u8],
    reserve: impl FnOnce(&str) -> Res<Option<T>>,
) -> Res<CoachFrame<T>> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Envelope {
        session: Session,
        #[serde(rename = "guidedSource")]
        guided_source: Option<String>,
        #[serde(rename = "historyCount", default)]
        history_count: usize,
        lesson: Value,
        lengths: Vec<usize>,
    }
    #[derive(Deserialize, Serialize)]
    #[serde(deny_unknown_fields)]
    struct Session {
        teacher: String,
        key: String,
    }
    let n = u32::from_le_bytes(
        bytes
            .get(..4)
            .ok_or("缺少请求头")?
            .try_into()
            .map_err(err)?,
    ) as usize;
    if n > 120_000 || n + 4 > bytes.len() {
        return Err("课堂资料过长或不完整".into());
    }
    let header: Envelope = serde_json::from_slice(&bytes[4..4 + n]).map_err(err)?;
    if header.session.teacher.is_empty()
        || header.session.teacher.len() > 64
        || header.session.key.len() > 64
    {
        return Err("课堂标识无效".into());
    }
    let history = header.history_count;
    let guard = if header.lesson["protocol"] == "studio.v2" {
        if history != 0
            || (header.session.key.is_empty()
                && (header.lesson["要求原会话"] == true
                    || header.lesson.get("continuation").is_some()))
        {
            return Err("独立提问不附带旧会话或历史录音".into());
        }
        validate_adaptive(
            &header.lesson,
            &header.lengths,
            header.guided_source.is_some(),
        )?;
        let id = header.lesson["requestId"].as_str().ok_or("课堂编号无效")?;
        let Some(guard) = reserve(id)? else {
            return Ok(CoachFrame::Stopped);
        };
        Some(guard)
    } else {
        None
    };
    if let Some(extra) = header.lesson.get("带练补充") {
        let rounds = extra["原音轮次"].as_array().ok_or("缺少历史轮次")?;
        let feedback = extra["反馈"].as_array().ok_or("缺少补充反馈范围")?;
        let valid = |ids: Vec<Option<u64>>| {
            matches!(ids.as_slice(), [] | [Some(1 | 2)] | [Some(1), Some(2)])
        };
        if header.guided_source.is_none()
            || header.session.key.is_empty()
            || header.lesson["要求原会话"] != true
            || header.lesson.get("近期对话").is_some()
            || rounds.len() != history
            || !valid(rounds.iter().map(Value::as_u64).collect())
            || !valid(feedback.iter().map(|item| item["轮次"].as_u64()).collect())
        {
            return Err("补充材料与原会话或轮次不一致".into());
        }
    } else if history > 2
        || (history > 0
            && (header.guided_source.is_none()
                || header.lesson["近期对话"].as_array().map(Vec::len) != Some(history)))
    {
        return Err("续课附件与历史轮次不一致".into());
    }
    if !header.lesson.is_object() || header.lengths.len() > 2 + history.min(1) {
        return Err("课堂请求格式无效".into());
    }
    let mut raw = &bytes[4 + n..];
    let mut audio = Vec::new();
    for size in header.lengths {
        if !(4800..=120 * 48000).contains(&size) || size % 2 != 0 || raw.len() < size {
            return Err("请使用 0.1 至 120 秒的可解码音频".into());
        }
        let samples = raw[..size]
            .chunks_exact(2)
            .map(|p| i16::from_le_bytes([p[0], p[1]]))
            .collect::<Vec<_>>();
        audio.push(STANDARD.encode(wav(&samples, 24000)?));
        raw = &raw[size..];
    }
    if !raw.is_empty() {
        return Err("附加数据与选中的音轨不一致".into());
    }
    let mut packet = json!({"session":header.session,"lesson":header.lesson,"audio":audio});
    if let Some(source) = header.guided_source {
        if audio.len() != 1 + history
            || (!matches!(source.as_str(), "mic" | "saved") && !single_receipt(&source))
        {
            return Err("带练音轨无效".into());
        }
        packet["guidedSource"] = Value::String(source);
        if history > 0 {
            packet["historyCount"] = json!(history);
        }
    }
    Ok(CoachFrame::Ready(packet, guard))
}
pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub fn now() -> i64 {
    millis(SystemTime::now())
}
fn millis(t: SystemTime) -> i64 {
    t.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as i64
}
pub fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
const LIMIT: u64 = 64 * 1024 * 1024;
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub source: String,
    pub lesson: String,
    pub time: i64,
    pub duration: f64,
    pub suffix: String,
    #[serde(rename = "ref")]
    pub reference: bool,
}
pub fn identify(data: &[u8]) -> Res<(&'static str, f64)> {
    if data.len() < 12 || data.len() as u64 > LIMIT {
        return Err("音频过短或超过 64 MiB".into());
    }
    if data.starts_with(b"RIFF") && &data[8..12] == b"WAVE" {
        let wav = hound::WavReader::new(Cursor::new(data)).map_err(err)?;
        if wav.duration() == 0 || wav.spec().sample_rate == 0 {
            return Err("空白 WAV 文件".into());
        }
        return Ok(("wav", wav.duration() as f64 / wav.spec().sample_rate as f64));
    }
    let ext = if data.starts_with(b"OggS") {
        "ogg"
    } else if &data[4..8] == b"ftyp" {
        "m4a"
    } else if data.starts_with(b"fLaC") {
        "flac"
    } else if data.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        "webm"
    } else if data.starts_with(b"ID3") || (data[0] == 255 && data[1] & 224 == 224) {
        "mp3"
    } else {
        return Err("不支持的音频格式".into());
    };
    Ok((ext, 0.))
}
pub fn wav(samples: &[i16], rate: u32) -> Res<Vec<u8>> {
    if rate == 0 || samples.len() < rate as usize / 10 {
        return Err("录音太短，请至少录制 0.1 秒".into());
    }
    let mut out = Cursor::new(Vec::new());
    let mut file = hound::WavWriter::new(
        &mut out,
        hound::WavSpec {
            channels: 1,
            sample_rate: rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .map_err(err)?;
    for s in samples {
        file.write_sample(*s).map_err(err)?;
    }
    file.finalize().map_err(err)?;
    Ok(out.into_inner())
}

pub struct Library {
    pub root: PathBuf,
    db: Connection,
}
// Increment when the DSP configuration or PCM conversion changes.
const ANALYSIS_VERSION: i64 = 1;
impl Library {
    pub fn open(root: PathBuf) -> Res<Self> {
        for sub in ["audio", "samples"] {
            fs::create_dir_all(root.join(sub)).map_err(err)?
        }
        let db = Connection::open(root.join("studio.sqlite3")).map_err(err)?;
        db.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS recordings(id TEXT PRIMARY KEY,meta TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS origins(path TEXT PRIMARY KEY,stamp TEXT NOT NULL,id TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS acoustics(id TEXT PRIMARY KEY,version INTEGER NOT NULL,report TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS lessons(id TEXT PRIMARY KEY, updated INTEGER NOT NULL, summary TEXT NOT NULL, body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )
        .map_err(err)?;
        Ok(Self { root, db })
    }
    pub fn measurements(&self) -> Res<Value> {
        let mut stmt = self
            .db
            .prepare("SELECT id,report FROM acoustics WHERE version=?1")
            .map_err(err)?;
        let rows = stmt
            .query_map([ANALYSIS_VERSION], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(err)?;
        let mut map = serde_json::Map::new();
        for row in rows {
            let (key, report) = row.map_err(err)?;
            if let Ok(Value::Object(fields)) = serde_json::from_str(&report) {
                map.insert(key, Value::Object(fields));
            }
        }
        Ok(Value::Object(map))
    }
    pub fn cache_measurement(&self, id: &str, report: &Value) -> Res<()> {
        if self.find(id)?.is_none()
            || !report["duration"].is_number()
            || !report["curve"].is_array()
        {
            return Err("无法关联分析记录".into());
        }
        self.db
            .execute(
                "INSERT OR REPLACE INTO acoustics(id,version,report) VALUES (?1,?2,?3)",
                params![id, ANALYSIS_VERSION, report.to_string()],
            )
            .map_err(err)?;
        Ok(())
    }
    pub fn preferences(&self) -> Res<Value> {
        match self.get("prefs")? {
            None => Ok(json!({})),
            Some(raw) => serde_json::from_str::<Value>(&raw)
                .ok()
                .filter(Value::is_object)
                .ok_or_else(|| {
                    "本机设置损坏，已保留原记录。请从备份恢复设置后再启动。".to_string()
                }),
        }
    }
    pub fn get(&self, key: &str) -> Res<Option<String>> {
        self.db
            .query_row("SELECT value FROM settings WHERE key=?1", [key], |r| {
                r.get(0)
            })
            .optional()
            .map_err(err)
    }
    pub fn put(&self, key: &str, val: &str) -> Res<()> {
        self.db
            .execute(
                "INSERT OR REPLACE INTO settings(key,value) VALUES(?1,?2)",
                params![key, val],
            )
            .map_err(err)?;
        Ok(())
    }
    // Store each classroom independently. The list only reads summaries, never
    // generated documents. A failed update must not advance the displayed index.
    pub fn lesson_catalog(&self) -> Res<Vec<String>> {
        let mut stmt = self
            .db
            .prepare("SELECT summary FROM lessons ORDER BY updated DESC, rowid DESC")
            .map_err(err)?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
        rows.map(|s| s.map_err(err)).collect()
    }
    pub fn lesson_read(&self, id: &str) -> Res<String> {
        self.db
            .query_row("SELECT body FROM lessons WHERE id=?1", [id], |r| r.get(0))
            .map_err(err)
    }
    pub fn lesson_save(&self, data: &str) -> Res<()> {
        if data.len() > 16_000_000 {
            return Err("本课记录过长，请收课后开启新练习".into());
        }
        let body: Value = serde_json::from_str(data).map_err(err)?;
        let invalid = "课堂记录不完整，原记录已保留";
        let id = body["id"].as_str().ok_or(invalid)?;
        let time = body["updated"].as_i64().ok_or(invalid)?;
        if id.len() != 36
            || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
            || body["version"] != 2
            || !body["goal"].is_string()
            || !body["teacher"].is_string()
            || !body["threads"].is_object()
            || !body["log"].is_array()
            || !body["takes"].is_array()
        {
            return Err(invalid.into());
        }
        // Early v2 rooms used one owner for both fields. A new student title
        // may be shared even if the original material remains teacher-only.
        let owner = if body["owner"].is_null() {
            &body["goalOwner"]
        } else {
            &body["owner"]
        };
        let shared = owner.is_null() || owner == &body["teacher"];
        let goal = if shared {
            body["goal"].as_str().unwrap_or_default()
        } else {
            ""
        };
        // The recording list needs historical goal labels, never prior materials,
        // lesson HTML or a different teacher's private heading.
        let mut past = serde_json::Map::new();
        if let Some(groups) = body["pastGoals"].as_object() {
            for (key, value) in groups {
                if key.parse::<u64>().is_ok()
                    && (value["owner"].is_null() || value["owner"] == body["teacher"])
                {
                    if let Some(title) = value["goal"].as_str() {
                        past.insert(key.clone(), json!({"goal":title}));
                    }
                }
            }
        }
        let summary = json!({"id":id,"goal":goal,"updated":time,
            "group":body["group"].as_u64().unwrap_or(1),"pastGoals":past,
            "teacher":body["teacher"],"closed":body["closed"],"count":body["takes"].as_array().map(Vec::len)});
        self.db.execute("INSERT INTO lessons(id,updated,summary,body) VALUES(?1,?2,?3,?4)
            ON CONFLICT(id) DO UPDATE SET updated=excluded.updated,summary=excluded.summary,body=excluded.body",
            params![id,time,summary.to_string(),data]).map_err(err)?;
        Ok(())
    }
    pub fn list(&self) -> Res<Vec<Entry>> {
        let mut stmt = self
            .db
            .prepare("SELECT meta FROM recordings ORDER BY rowid DESC")
            .map_err(err)?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
        rows.map(|s| serde_json::from_str(&s.map_err(err)?).map_err(err))
            .collect()
    }
    pub fn find(&self, id: &str) -> Res<Option<Entry>> {
        let row: Option<String> = self
            .db
            .query_row("SELECT meta FROM recordings WHERE id=?1", [id], |r| {
                r.get(0)
            })
            .optional()
            .map_err(err)?;
        row.map(|s| serde_json::from_str(&s).map_err(err))
            .transpose()
    }
    fn path(&self, e: &Entry) -> PathBuf {
        self.root
            .join("audio")
            .join(format!("{}.{}", e.id, e.suffix))
    }
    pub fn read(&self, id: &str) -> Res<Vec<u8>> {
        let e = self.find(id)?.ok_or("录音未入库")?;
        let bytes = fs::read(self.path(&e)).map_err(err)?;
        if digest(&bytes) != id {
            return Err("原音校验失败，文件可能已损坏".into());
        }
        Ok(bytes)
    }
    pub fn insert(&self, data: &[u8], mut entry: Entry) -> Res<(Entry, bool)> {
        let (suffix, duration) = identify(data)?;
        entry.id = digest(data);
        entry.suffix = suffix.to_string();
        if duration > 0. {
            entry.duration = duration
        }
        if entry.name.chars().count() > 240
            || entry.lesson.len() > 200
            || !entry.duration.is_finite()
            || entry.duration < 0.
        {
            return Err("录音信息无效".into());
        }
        let dest = self.path(&entry);
        if dest.exists() {
            if fs::read(&dest).map_err(err)? != data {
                return Err("校验冲突，已保留原音".into());
            }
        } else {
            let stage = dest.with_extension("part");
            let mut f = fs::File::create(&stage).map_err(err)?;
            f.write_all(data).and_then(|_| f.sync_all()).map_err(err)?;
            drop(f);
            fs::rename(stage, &dest).map_err(err)?;
        }
        if let Some(old) = self.find(&entry.id)? {
            return Ok((old, false));
        }
        let meta = serde_json::to_string(&entry).map_err(err)?;
        self.db
            .execute(
                "INSERT INTO recordings(id,meta) VALUES(?1,?2)",
                params![entry.id, meta],
            )
            .map_err(err)?;
        Ok((entry, true))
    }
    fn import_path(
        &self,
        path: &Path,
        source: &str,
        lesson: &str,
        time: Option<i64>,
    ) -> Res<Option<Entry>> {
        let info = fs::symlink_metadata(path).map_err(err)?;
        if !info.is_file() || info.len() > LIMIT {
            return Err("音频类型或大小不支持".into());
        }
        let when = info.modified().map_err(err)?;
        let stamp = format!("{}:{}", info.len(), millis(when));
        let locator = path.to_string_lossy();
        if self
            .db
            .query_row(
                "SELECT 1 FROM origins WHERE path=?1 AND stamp=?2",
                params![locator, stamp],
                |r| r.get::<_, i32>(0),
            )
            .optional()
            .map_err(err)?
            .is_some()
        {
            return Ok(None);
        }
        let data = fs::read(path).map_err(err)?;
        let stem = path.file_stem().unwrap_or_default().to_string_lossy();
        if source == "手机" && digest(&data) != stem {
            return Err("手机录音尚未写完或校验失败".into());
        }
        let title = match source {
            "手机" => "手机录音",
            "历史训练" => "历史练习",
            "网页" => "网页录音",
            _ => stem.as_ref(),
        };
        let (e, new) = self.insert(
            &data,
            Entry {
                id: String::new(),
                name: title.into(),
                source: source.into(),
                lesson: lesson.into(),
                time: time.unwrap_or_else(|| millis(when)),
                duration: 0.,
                suffix: String::new(),
                reference: false,
            },
        )?;
        self.db
            .execute(
                "INSERT OR REPLACE INTO origins(path,stamp,id) VALUES(?1,?2,?3)",
                params![locator, stamp, e.id],
            )
            .map_err(err)?;
        Ok(new.then_some(e))
    }
    pub fn scan(&self, project: Option<&Path>, initial: bool, lesson: &str) -> Value {
        let mut fresh = Vec::new();
        let mut skipped = 0;
        let mut add =
            |p: PathBuf, s: &str, l: &str, t: Option<i64>| match self.import_path(&p, s, l, t) {
                Ok(Some(e)) => fresh.push(e),
                Ok(None) => (),
                Err(_) => skipped += 1,
            };
        let mut phone_dirs = vec![self.root.join("audio")];
        if let Some(root) = project {
            phone_dirs.push(root.join("mobile_probe/captures"))
        }
        for dir in phone_dirs {
            for p in files(&dir) {
                if p.extension().is_some_and(|x| x == "wav")
                    && p.file_stem().is_some_and(|x| x.len() == 64)
                {
                    if dir == self.root.join("audio")
                        && self
                            .find(&p.file_stem().unwrap().to_string_lossy())
                            .ok()
                            .flatten()
                            .is_some()
                    {
                        continue;
                    }
                    add(p, "手机", lesson, None)
                }
            }
        }
        if let Some(root) = project {
            for d in files(&root.join("data/voice_coach")).filter(|p| p.is_dir()) {
                if let Some(meta) = read_json(&d.join("info.json")) {
                    let ext = meta["format"].as_str().unwrap_or_default();
                    if supported(ext) {
                        add(
                            d.join(format!("audio.{ext}")),
                            "网页",
                            lesson,
                            parse_time(&meta["created"]),
                        )
                    }
                }
            }
            if initial {
                for d in files(&root.join("data/sessions")).flat_map(|day| files(&day)) {
                    let name = d.file_name().unwrap_or_default().to_string_lossy();
                    if name.starts_with("smoke_") {
                        continue;
                    }
                    if let Some(meta) = read_json(&d.join("manifest.json")) {
                        for p in files(&d).filter(|p| is_audio(p)) {
                            add(p, "历史训练", "history", parse_time(&meta["startedAt"]))
                        }
                    }
                }
                for p in files(root).filter(|p| is_audio(p)) {
                    add(p, "导入", "history", None)
                }
            }
        }
        fresh.sort_by_key(|t| t.time);
        json!({"fresh":fresh,"skipped":skipped})
    }
}
fn files(dir: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|f| f.path())
        .filter(|p| !p.is_symlink())
}
fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}
fn parse_time(val: &Value) -> Option<i64> {
    val.as_i64().or_else(|| {
        time::OffsetDateTime::parse(
            val.as_str()?,
            &time::format_description::well_known::Rfc3339,
        )
        .ok()
        .map(|t| (t.unix_timestamp_nanos() / 1_000_000) as i64)
    })
}
fn supported(s: &str) -> bool {
    matches!(s, "wav" | "mp3" | "m4a" | "webm" | "ogg" | "flac")
}
fn is_audio(p: &Path) -> bool {
    p.extension()
        .is_some_and(|e| supported(&e.to_string_lossy().to_ascii_lowercase()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn adaptive_classrooms_are_additive_and_independent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("studio");
        fs::create_dir_all(&path).unwrap();
        let old = Connection::open(path.join("studio.sqlite3")).unwrap();
        old.execute_batch("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT INTO settings VALUES ('coach.v1','old lesson');").unwrap();
        drop(old);
        let db = Library::open(path.clone()).unwrap();
        let one = "11111111-0000-1111-2222-333333333333";
        let two = "22222222-0000-1111-2222-333333333333";
        let mut body = json!({"version":2,"id":one,"updated":1,"goal":"unit","teacher":"local","threads":{},"log":[{"artifact":"private"}],"takes":[]});
        db.lesson_save(&body.to_string()).unwrap();
        body["id"] = json!(two);
        body["updated"] = json!(2);
        body["group"] = json!(3);
        body["pastGoals"] = json!({
            "1":{"goal":"old title","material":"private"},
            "2":{"goal":"private goal","owner":"other"}
        });
        db.lesson_save(&body.to_string()).unwrap();
        body["log"] = Value::Null;
        assert!(db.lesson_save(&body.to_string()).is_err());
        drop(db);
        let db = Library::open(path).unwrap();
        assert_eq!(db.get("coach.v1").unwrap().as_deref(), Some("old lesson"));
        let summaries = db.lesson_catalog().unwrap();
        assert_eq!(summaries.len(), 2);
        assert!(summaries[0].contains(two));
        assert!(summaries[0].contains("old title"));
        assert!(!summaries.join("").contains("private"));
        assert!(db.lesson_read(two).unwrap().contains("private"));
        assert!(db.lesson_read(one).unwrap().contains(one));
    }
    #[test]
    fn lesson_catalog_shares_only_student_or_current_teacher_goals() {
        let dir = tempfile::tempdir().unwrap();
        let db = Library::open(dir.path().join("studio")).unwrap();
        let mut body = json!({
            "version":2, "id":"11111111-0000-1111-2222-333333333333", "updated":1,
            "teacher":"local", "goal":"student goal", "materialOwner":"other",
            "material":"private page", "threads":{}, "log":[], "takes":[]
        });
        for (field, owner, visible) in [
            ("owner", "other", false),
            ("goalOwner", "other", false),
            ("goalOwner", "local", true),
            ("materialOwner", "other", true),
        ] {
            body[field] = json!(owner);
            db.lesson_save(&body.to_string()).unwrap();
            let summary = db.lesson_catalog().unwrap().pop().unwrap();
            assert_eq!(
                summary.contains("student goal"),
                visible,
                "{field}: {owner}"
            );
            assert!(!summary.contains("private page"));
            body.as_object_mut().unwrap().remove(field);
        }
    }
    #[test]
    fn teacher_can_only_receive_the_selected_segment() {
        let mut payload = json!({
            "protocol":"studio.v2","profile":{"name":"test"},
            "requestId":"11111111-2222-3333-4444-555555555555",
            "resources":{"pages":[],"tracks":[{"slot":"B","duration":0.5,"measurement":{"duration":0.5}}]},
            "turn":{"student":"check","attached":["B"]}
        });
        let frame = |data: &Value, size: usize| {
            let meta = json!({"lesson":data,"session":{"teacher":"example","key":"key"},
              "guidedSource":"mic","lengths":[size]})
            .to_string();
            let mut buf = (meta.len() as u32).to_le_bytes().to_vec();
            buf.extend(meta.as_bytes());
            buf.resize(buf.len() + size, 0);
            buf
        };
        assert!(coach_packet(&frame(&payload, 24000)).is_ok());
        let mut incomplete = frame(&payload, 24000);
        incomplete.pop();
        let denied: Res<CoachFrame<()>> = reserve_and_pack(&incomplete, |id| {
            assert_eq!(id, payload["requestId"]);
            Err("registration failed".into())
        });
        assert_eq!(denied.unwrap_err(), "registration failed");
        assert!(matches!(
            reserve_and_pack(&incomplete, |_| Ok(None::<()>)),
            Ok(CoachFrame::Stopped)
        ));
        let result = reserve_and_pack(&frame(&payload, 24000), |id| Ok(Some(id.to_owned())));
        assert!(matches!(result, Ok(CoachFrame::Ready(_, Some(id))) if id == payload["requestId"]));
        assert!(coach_packet(&frame(&payload, 48000)).is_err());
        payload["turn"]["attached"] = json!(["A"]);
        assert!(coach_packet(&frame(&payload, 24000)).is_err());
        payload["turn"]["attached"] = json!(["B"]);
        payload["resources"]["tracks"][0]["measurement"]["duration"] = json!(2.);
        assert!(coach_packet(&frame(&payload, 24000)).is_err());
    }
    #[test]
    fn coach_reply_after_login_banner() {
        assert!(coach_result(b"welcome\r\n{}\r\n \r\n").is_ok());
        assert_eq!(
            coach_result(b"welcome\n{\"model\":\"fixture\"}\n").unwrap()["model"],
            "fixture"
        );
        assert!(coach_result(b"welcome\n").is_err());
    }
    #[test]
    fn coaching_payload_includes_only_selected_audio() {
        fn packet(lengths: Vec<usize>, len: usize) -> Vec<u8> {
            let header = json!({"session":{"teacher":"actor","key":"k"},"lesson":{"name":"test"},"lengths":lengths}).to_string();
            let mut v = (header.len() as u32).to_le_bytes().to_vec();
            v.extend(header.as_bytes());
            v.resize(v.len() + len, 0);
            v
        }
        assert_eq!(
            coach_packet(&packet(vec![], 0)).unwrap()["session"]["teacher"],
            "actor"
        );
        assert_eq!(
            coach_packet(&packet(vec![], 0)).unwrap()["audio"],
            json!([])
        );
        assert!(coach_packet(&packet(vec![], 4800)).is_err());
        assert!(coach_packet(&packet(vec![4800], 4799)).is_err());
        assert!(coach_packet(&packet(vec![4800; 3], 14400)).is_err());
        assert_eq!(
            coach_packet(&packet(vec![4800; 2], 9600)).unwrap()["audio"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
    }
    #[test]
    fn guided_audio_requires_single_track_and_valid_origin() {
        let packet = |origin: &str, n: usize| {
            let header=json!({"session":{"teacher":"actor","key":"k"},"guidedSource":origin,"lesson":{},"lengths":vec![4800;n]}).to_string();
            let mut bytes = (header.len() as u32).to_le_bytes().to_vec();
            bytes.extend(header.as_bytes());
            bytes.resize(bytes.len() + 4800 * n, 0);
            coach_packet(&bytes)
        };
        assert!(packet("", 1).is_err());
        assert!(packet("mic", 0).is_err());
        assert!(packet("mic", 2).is_err());
        assert!(packet("not-a-pair", 1).is_err());
        assert_eq!(packet("mic", 1).unwrap()["guidedSource"], "mic");
        assert!(packet("saved", 2).is_err());
        assert_eq!(packet("saved", 1).unwrap()["guidedSource"], "saved");
        assert!(packet(&"a".repeat(24), 1).is_err());
        let marker = format!("{}:2:2:1000:{}", "a".repeat(24), "b".repeat(64));
        assert!(packet(&marker, 1).is_ok());
        assert!(packet(&marker.replace(":2:2:", ":3:2:"), 1).is_err());
    }
    #[test]
    fn resume_requires_guided_source_and_matching_context() {
        let packet = |count: usize, history: usize, source: Option<&str>| {
            let header = json!({"session":{"teacher":"actor","key":"k"},"guidedSource":source,
               "historyCount":history,"lesson":{"近期对话":[{},{}]},"lengths":vec![4800;count]})
            .to_string();
            let mut bytes = (header.len() as u32).to_le_bytes().to_vec();
            bytes.extend(header.as_bytes());
            bytes.resize(bytes.len() + 4800 * count, 0);
            coach_packet(&bytes)
        };
        assert!(packet(3, 2, None).is_err());
        assert!(packet(3, 1, Some("mic")).is_err());
        assert!(packet(3, 1, Some("saved")).is_err());
        assert!(packet(3, 2, Some("saved")).is_ok());
        assert!(packet(2, 2, Some("mic")).is_err());
        assert!(packet(4, 3, Some("mic")).is_err());
        let p = packet(3, 2, Some("mic")).unwrap();
        assert_eq!(p["historyCount"], 2);
        assert_eq!(p["audio"].as_array().unwrap().len(), 3);
    }
    #[test]
    fn supplements_require_a_live_guided_request_and_ordered_rounds() {
        let packet = |ids: Vec<u8>, count: usize, live: bool| {
            let header=json!({"session":{"teacher":"actor","key":"k"},"guidedSource":"saved",
                "historyCount":count,"lesson":{"要求原会话":live,"带练补充":{"反馈":[],"原音轮次":ids}},
                "lengths":vec![4800;count+1]}).to_string();
            let mut bytes = (header.len() as u32).to_le_bytes().to_vec();
            bytes.extend(header.as_bytes());
            bytes.resize(bytes.len() + 4800 * (count + 1), 0);
            coach_packet(&bytes)
        };
        assert!(packet(vec![2], 1, true).is_ok());
        assert!(packet(vec![1, 2], 2, true).is_ok());
        assert!(packet(vec![1], 1, false).is_err());
        assert!(packet(vec![1, 1], 2, true).is_err());
        assert!(packet(vec![2, 1], 2, true).is_err());
        assert!(packet(vec![1], 2, true).is_err());
        assert!(packet(vec![3], 1, true).is_err());
    }
    #[test]
    fn damaged_preferences_are_not_a_first_run() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(dir.path().join("studio")).unwrap();
        lib.put("coach.v1", r#"{"active":"actor","custom":{},"rooms":{}}"#)
            .unwrap();
        assert_eq!(lib.preferences().unwrap(), json!({}));
        for raw in ["{invalid", "null", "[]"] {
            lib.put("prefs", raw).unwrap();
            assert!(lib.preferences().is_err());
            assert_eq!(lib.get("prefs").unwrap().as_deref(), Some(raw));
        }
    }
    #[test]
    fn migrate_without_overwriting() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let folder = root.join("data/sessions/2026/real");
        let test = root.join("data/sessions/2026/smoke_skip");
        let inbox = root.join("mobile_probe/captures");
        let web = root.join("data/voice_coach/take");
        for d in [&folder, &test, &inbox, &web] {
            fs::create_dir_all(d).unwrap()
        }
        for (i, d) in [&folder, &test].iter().enumerate() {
            fs::write(
                d.join("manifest.json"),
                r#"{"startedAt":"2026-01-01T00:00:00Z"}"#,
            )
            .unwrap();
            fs::write(
                d.join("raw.wav"),
                wav(&vec![i as i16; 16000], 16000).unwrap(),
            )
            .unwrap();
        }
        let bytes = wav(&[23; 16000], 16000).unwrap();
        fs::write(web.join("info.json"), r#"{"created":123,"format":"wav"}"#).unwrap();
        fs::write(web.join("audio.wav"), wav(&[8; 16000], 16000).unwrap()).unwrap();
        fs::write(inbox.join(format!("{}.wav", digest(&bytes))), &bytes).unwrap();
        fs::write(root.join("copy.wav"), &bytes).unwrap();
        let lib = Library::open(root.join("studio")).unwrap();
        assert_eq!(
            lib.scan(Some(root), true, "morning")["fresh"]
                .as_array()
                .unwrap()
                .len(),
            3
        );
        assert_eq!(lib.scan(Some(root), true, "morning")["fresh"], json!([]));
        assert_eq!(lib.read(&digest(&bytes)).unwrap(), bytes);
        assert!(lib.read("../invalid").is_err());
        assert!(lib.list().unwrap().iter().any(|e| e.time == 1767225600000));
        assert_eq!(fs::read(root.join("copy.wav")).unwrap(), bytes);
        lib.put("prefs", "test").unwrap();
        let report = json!({"duration":1,"curve":[[0.1,200,-18]]});
        assert!(lib.cache_measurement("unknown", &report).is_err());
        lib.cache_measurement(&digest(&bytes), &report).unwrap();
        drop(lib);
        let lib = Library::open(root.join("studio")).unwrap();
        assert_eq!(lib.get("prefs").unwrap().unwrap(), "test");
        assert_eq!(lib.measurements().unwrap()[digest(&bytes)], report);
        assert_eq!(lib.list().unwrap().len(), 3);
    }
    #[test]
    fn damaged_files_not_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(dir.path().join("studio")).unwrap();
        let bytes = wav(&[14; 16000], 16000).unwrap();
        let p = dir.path().join("take.wav");
        fs::write(&p, &bytes).unwrap();
        let entry = lib.import_path(&p, "电脑", "test", None).unwrap().unwrap();
        fs::write(lib.path(&entry), b"broken").unwrap();
        assert!(lib.read(&entry.id).is_err());
        assert!(lib.insert(&bytes, entry).is_err());
        assert!(identify(b"not a recording").is_err());
    }
}
