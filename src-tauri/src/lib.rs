use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, net::Ipv4Addr, time::Duration};
use tauri::{plugin::PluginHandle, Manager};

struct Studio(PluginHandle<tauri::Wry>);

#[derive(Serialize, Deserialize)]
struct Connection {
    routes: Vec<Endpoint>,
    ca: String,
    token: String,
}

fn digest(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}

fn wav(pcm: &[u8]) -> Result<Vec<u8>, String> {
    if !(9600..=2880000).contains(&pcm.len()) || pcm.len() % 2 != 0 {
        return Err("请至少录制 0.1 秒".into());
    }
    let size = pcm.len() as u32;
    let mut out = Vec::with_capacity(44 + pcm.len());
    out.extend(b"RIFF");
    out.extend((size + 36).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend([1, 0, 1, 0]);
    out.extend(48000u32.to_le_bytes());
    out.extend(96000u32.to_le_bytes());
    out.extend([2, 0, 16, 0]);
    out.extend(b"data");
    out.extend(size.to_le_bytes());
    out.extend(pcm);
    Ok(out)
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Lan,
    Tailscale,
    Easytier,
    Virtual,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
struct Endpoint {
    kind: Kind,
    host: Ipv4Addr,
}

impl Endpoint {
    fn valid(self) -> bool {
        let [a, b, c, _] = self.host.octets();
        match self.kind {
            Kind::Tailscale => {
                a == 100
                    && (64..=127).contains(&b)
                    && !matches!((b, c), (100, 0 | 100) | (115, 92 | 93))
            }
            _ => self.host.is_private(),
        }
    }

    fn label(self) -> &'static str {
        match self.kind {
            Kind::Lan => "家庭局域网",
            Kind::Tailscale => "Tailscale",
            Kind::Easytier => "EasyTier",
            Kind::Virtual => "虚拟内网",
        }
    }

    fn url(self, route: &str) -> String {
        format!("https://{}:18773/{}", self.host, route)
    }
}

fn client(c: &Connection) -> Result<reqwest::Client, String> {
    if !(1..=8).contains(&c.routes.len())
        || !c.routes.iter().all(|r| r.valid())
        || c.token.len() != 64
        || !c.token.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("无效的私网配对信息，请刷新电脑二维码".into());
    }
    let ca = STANDARD.decode(&c.ca).map_err(|_| "证书格式不正确")?;
    let cert = reqwest::Certificate::from_der(&ca).map_err(|_| "无法读取证书")?;
    reqwest::Client::builder()
        .no_proxy()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .tls_built_in_root_certs(false)
        .add_root_certificate(cert)
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())
}

async fn request(c: &Connection, route: &str, data: &[u8]) -> Result<Value, String> {
    let http = client(c)?;
    let mut routes = c.routes.clone();
    routes.sort_by_key(|r| r.kind);
    // Start the TLS checks together. Only the selected path gets credentials or audio.
    let mut checks = Vec::new();
    for endpoint in routes {
        let probe = http
            .get(endpoint.url("probe"))
            .timeout(Duration::from_millis(if endpoint.kind == Kind::Lan {
                1500
            } else {
                5000
            }));
        checks.push((endpoint,tauri::async_runtime::spawn(async move {
            matches!(probe.send().await,Ok(response) if response.status()==reqwest::StatusCode::NO_CONTENT)
        })));
    }
    for (endpoint, check) in checks {
        if !check.await.map_err(|_| "检查网络时发生错误")? {
            continue;
        }
        let result = http
            .post(endpoint.url(route))
            .bearer_auth(&c.token)
            .body(data.to_vec())
            .send()
            .await;
        let resp = match result {
            Ok(resp) => resp,
            Err(e) if e.is_connect() || route != "pair" => continue,
            Err(_) => return Err("配对回执丢失，请检查电脑状态并重新扫码".into()),
        };
        if resp.status() == reqwest::StatusCode::FORBIDDEN && route != "pair" {
            return Err("授权已失效，请重新扫码".into());
        }
        if !resp.status().is_success() {
            return Err(format!(
                "电脑拒绝请求（{}），请刷新电脑配对页后重新扫码",
                resp.status()
            ));
        }
        let mut reply: Value = resp.json().await.map_err(|_| "回执无效")?;
        reply["network"] = json!(endpoint.label());
        reply["host"] = json!(endpoint.host);
        return Ok(reply);
    }
    Err(OFFLINE.into())
}

static CONFIG_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
const OFFLINE: &str = "暂时无法连接电脑，正在等待网络恢复。请检查电脑接收端和私网连接。";

fn updated(c: &Connection, reply: &Value) -> Option<Vec<Endpoint>> {
    let mut live: Vec<Endpoint> = serde_json::from_value(reply.get("routes")?.clone()).ok()?;
    if !(1..=8).contains(&live.len()) || live.iter().any(|r| !r.valid()) {
        return None;
    }
    // Retain a fallback per missing transport while a network is temporarily down.
    for old in &c.routes {
        if live.len() < 8 && !live.iter().any(|r| r.kind == old.kind) {
            live.push(*old)
        }
    }
    live.sort_by_key(|r| r.kind);
    Some(live)
}

async fn connected(
    plugin: &PluginHandle<tauri::Wry>,
    config: &std::path::Path,
    mut c: Connection,
    route: &str,
    data: Vec<u8>,
) -> Result<Value, String> {
    let response = request(&c, route, &data).await;
    let reply = match response {
        Err(e) if e == OFFLINE => {
            let service = format!("VoiceLink-{}", &digest(c.ca.as_bytes())[..16]);
            let hint: Value = plugin
                .run_mobile_plugin_async("discover", json!({"service":service}))
                .await
                .map_err(|_| OFFLINE)?;
            let host: Ipv4Addr = hint["host"]
                .as_str()
                .unwrap_or("")
                .parse()
                .map_err(|_| OFFLINE)?;
            if !host.is_private() {
                return Err(OFFLINE.into());
            }
            let candidate = Connection {
                routes: vec![Endpoint {
                    host,
                    kind: Kind::Lan,
                }],
                ca: c.ca.clone(),
                token: c.token.clone(),
            };
            request(&candidate, route, &data).await?
        }
        r => r?,
    };
    if let Some(routes) = updated(&c, &reply) {
        if routes != c.routes {
            let _guard = CONFIG_LOCK.lock().map_err(|_| "保存连接失败")?;
            let current = connection(config)?;
            if current.token == c.token && current.ca == c.ca && current.routes == c.routes {
                c.routes = routes;
                save(config, &serde_json::to_vec(&c).map_err(|e| e.to_string())?)?;
            }
        }
    }
    Ok(reply)
}

fn io_error(err: std::io::Error) -> String {
    format!("手机存储错误：{err}")
}

fn save(path: &std::path::Path, data: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let tmp = path.with_extension("part");
    let mut f = fs::File::create(&tmp).map_err(io_error)?;
    f.write_all(data)
        .and_then(|_| f.sync_all())
        .map_err(io_error)?;
    fs::rename(tmp, path).map_err(io_error)
}

fn connection(path: &std::path::Path) -> Result<Connection, String> {
    serde_json::from_slice(&fs::read(path).map_err(io_error)?)
        .map_err(|_| "配对记录损坏，请重新扫码".into())
}

fn destination(c: &Connection) -> String {
    digest(c.token.as_bytes())
}

#[derive(Serialize)]
struct Take {
    id: String,
    created: u64,
    seconds: f64,
    status: &'static str,
    #[serde(skip)]
    path: std::path::PathBuf,
}

fn history(folder: &std::path::Path, target: &str) -> Result<Vec<Take>, String> {
    let mut list = Vec::new();
    for entry in fs::read_dir(folder).map_err(io_error)? {
        let path = entry.map_err(io_error)?.path();
        if path.extension().and_then(|x| x.to_str()) != Some("wav") {
            continue;
        }
        let name = path
            .file_stem()
            .and_then(|x| x.to_str())
            .ok_or("文件名错误")?;
        let (id, tag) = name.split_once('.').ok_or("录音状态缺失")?;
        let created = id
            .split_once('-')
            .ok_or("录音编号错误")?
            .0
            .parse::<u64>()
            .map_err(|_| "录音时间错误")?;
        let status = match tag {
            "sent" => "sent",
            "local" => "local",
            t if t == target => "pending",
            _ => "other",
        };
        let size = path.metadata().map_err(io_error)?.len();
        list.push(Take {
            id: id.into(),
            created,
            seconds: size.saturating_sub(44) as f64 / 96000.,
            status,
            path,
        });
    }
    list.sort_by_key(|r| std::cmp::Reverse(r.created));
    Ok(list)
}

#[tauri::command]
async fn studio(
    app: tauri::AppHandle,
    action: String,
    ticket: Option<String>,
    id: Option<String>,
    auto: Option<bool>,
) -> Result<Value, String> {
    let plugin = &app.state::<Studio>().0;
    if matches!(action.as_str(), "start" | "scan" | "meter") {
        return plugin
            .run_mobile_plugin_async(&action, json!({}))
            .await
            .map_err(|e| e.to_string());
    }
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let folder = root.join("takes");
    fs::create_dir_all(&folder).map_err(io_error)?;
    let config = root.join("paired.json");
    let preference = root.join("automatic");
    if action == "preference" {
        let enabled = auto.ok_or("缺少自动发送设置")?;
        save(&preference, if enabled { b"1" } else { b"0" })?;
        return Ok(json!({"enabled":enabled}));
    }
    if action == "load_preference" {
        let enabled = match fs::read(&preference) {
            Ok(bytes) if bytes == b"1" => true,
            Ok(bytes) if bytes == b"0" => false,
            Ok(_) => return Err("自动发送设置损坏，已暂停发送".into()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                // Existing paired 0.3.0 installs must explicitly opt back in.
                let default = !config.try_exists().map_err(io_error)? && auto != Some(false);
                save(&preference, if default { b"1" } else { b"0" })?;
                default
            }
            Err(e) => return Err(io_error(e)),
        };
        return Ok(json!({"enabled":enabled}));
    }
    let enabled = || matches!(fs::read(&preference),Ok(bytes) if bytes==b"1");
    if matches!(action.as_str(), "pair" | "send" | "ping") {
        plugin
            .run_mobile_plugin_async::<Value>("network", json!({}))
            .await
            .map_err(|e| e.to_string())?;
    }
    // A new pairing must never inherit the previous destination's unsent audio.
    let target = if config.is_file() {
        connection(&config)
            .map(|c| destination(&c))
            .unwrap_or_default()
    } else {
        String::new()
    };
    match action.as_str() {
        "finish" => {
            let v: Value = plugin
                .run_mobile_plugin_async("finish", json!({}))
                .await
                .map_err(|e| e.to_string())?;
            let raw = cache.join("voice.pcm");
            if v["path"].as_str() != raw.to_str() {
                return Err("录音目录不匹配".into());
            }
            let pcm = fs::read(&raw).map_err(io_error)?;
            let data = wav(&pcm)?;
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|e| e.to_string())?
                .as_millis();
            let hash = digest(&data);
            let tag = if auto == Some(true) && enabled() && !target.is_empty() {
                &target[..]
            } else {
                "local"
            };
            let id = format!("{stamp}-{hash}");
            save(&folder.join(format!("{id}.{tag}.wav")), &data)?;
            let _ = fs::remove_file(raw);
            let peak = pcm
                .chunks_exact(2)
                .map(|x| i16::from_le_bytes([x[0], x[1]]).unsigned_abs())
                .max()
                .unwrap_or(0);
            Ok(json!({"id":id,"seconds":pcm.len() as f64/96000.,"peak":peak}))
        }
        "status" => Ok(json!({"takes":history(&folder,&target)?,"paired":!target.is_empty()})),
        "pair" => {
            let mut c: Connection = serde_json::from_str(ticket.as_deref().unwrap_or(""))
                .map_err(|_| "请扫描电脑的配对码，下载码无法配对")?;
            let reply = request(&c, "pair", &[]).await?;
            c.token = reply["session"].as_str().ok_or("配对回执无效")?.to_owned();
            if let Some(routes) = updated(&c, &reply) {
                c.routes = routes;
            }
            client(&c)?;
            let _guard = CONFIG_LOCK.lock().map_err(|_| "保存连接失败")?;
            save(&config, &serde_json::to_vec(&c).map_err(|e| e.to_string())?)?;
            Ok(json!({"network":reply["network"]}))
        }
        "ping" => connected(plugin, &config, connection(&config)?, "status", vec![]).await,
        "play" | "send" => {
            let take = history(&folder, &target)?
                .into_iter()
                .find(|r| Some(&r.id) == id.as_ref())
                .ok_or("未找到这条录音")?;
            let data = fs::read(&take.path).map_err(io_error)?;
            let hash = digest(&data);
            if !take.id.ends_with(&hash) {
                return Err("手机文件校验失败".into());
            }
            if action == "play" {
                save(&cache.join("voice.wav"), &data)?;
                return plugin
                    .run_mobile_plugin_async("play", json!({}))
                    .await
                    .map_err(|e| e.to_string());
            }
            let c = connection(&config)?;
            if auto == Some(true)
                && (!enabled() || take.status != "pending" || destination(&c) != target)
            {
                return Err("自动发送目标已改变，请手动确认".into());
            }
            let reply = connected(plugin, &config, c, "take", data).await?;
            if reply["sha256"] != hash {
                return Err("电脑回执校验失败".into());
            }
            if take.status != "sent" {
                fs::rename(&take.path, folder.join(format!("{}.sent.wav", take.id)))
                    .map_err(io_error)?;
            }
            Ok(reply)
        }
        _ => Err("操作无效".into()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("studio")
                .setup(|app, api| {
                    #[cfg(target_os = "android")]
                    app.manage(Studio(api.register_android_plugin(
                        "io.voicecoach.voicelink",
                        "StudioPlugin",
                    )?));
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![studio])
        .run(tauri::generate_context!())
        .expect("VoiceProbe startup failed")
}
