use crate::{home_coach, phone};
use serde_json::Value;
use std::{
    env,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, Stdio},
    sync::{mpsc, Mutex, OnceLock},
    thread,
    time::Duration,
};
use voicelink_studio::{err, Res};

struct Bridge {
    remote: bool,
    child: Child,
    input: Option<mpsc::Sender<Vec<u8>>>,
    replies: mpsc::Receiver<Res<Value>>,
}

// One outstanding frame. Never replay a request after a partial write or a timeout.
static BRIDGE: Mutex<Option<Bridge>> = Mutex::new(None);
// A cancellation must not wait behind the blocking turn it is meant to interrupt.
// A request id binds it to exactly one frame, even after switching teachers.
struct Flight {
    id: String,
    writer: Option<mpsc::Sender<Vec<u8>>>,
    cancelled: bool,
}
struct FlightState {
    current: Option<Flight>,
    // A small stop command may overtake the audio IPC before header decoding.
    early_stop: Option<String>,
}
static FLIGHT: Mutex<FlightState> = Mutex::new(FlightState {
    current: None,
    early_stop: None,
});
pub struct Reservation;
impl Drop for Reservation {
    fn drop(&mut self) {
        if let Ok(mut slot) = FLIGHT.lock() {
            slot.current = None;
        }
    }
}
pub fn stopped_before_submission() -> Value {
    serde_json::json!({"advice":{},"cancelled":true,"submitted":false})
}
pub fn reserve(id: &str) -> Res<Option<Reservation>> {
    let mut slot = FLIGHT.lock().map_err(err)?;
    if slot.current.is_some() {
        return Err("本机拦截：老师正在处理上一条消息".into());
    }
    if slot.early_stop.take().as_deref() == Some(id) {
        return Ok(None);
    }
    slot.current = Some(Flight {
        id: id.to_string(),
        writer: None,
        cancelled: false,
    });
    Ok(Some(Reservation))
}
#[tauri::command]
pub fn coach_cancel(id: String) -> Res<bool> {
    let mut slot = FLIGHT.lock().map_err(err)?;
    let Some(f) = slot.current.as_mut() else {
        if id.len() != 36 {
            return Ok(false);
        }
        slot.early_stop = Some(id);
        return Ok(true);
    };
    if f.id != id {
        return Ok(false);
    }
    if f.cancelled {
        return Ok(true);
    }
    f.cancelled = true;
    if let Some(tx) = &f.writer {
        let mut frame = serde_json::to_vec(&serde_json::json!({"cancel":id})).map_err(err)?;
        frame.push(b'\n');
        tx.send(frame).map_err(|_| LOST)?;
    }
    Ok(true)
}
const EXPIRED: &str = "原会话已失效，本轮材料未发送。请重新预览。";
const LOST: &str = "课堂连接中断，请检查 Codex 服务和网络，重新预览后再发送。";

// Keep the route shown in the preview fixed for the lifetime of this window.
fn home_dir() -> Option<&'static PathBuf> {
    static HOME: OnceLock<Option<PathBuf>> = OnceLock::new();
    HOME.get_or_init(|| {
        let dir = PathBuf::from(env::var_os("LOCALAPPDATA")?).join("VoiceLink/HomeCoach");
        home_coach::configured(&dir).then_some(dir)
    })
    .as_ref()
}
pub fn uses_home() -> bool {
    home_dir().is_some()
}
impl Bridge {
    fn launch(id: Option<&str>) -> Res<Self> {
        let system =
            PathBuf::from(env::var_os("SystemRoot").ok_or("本机拦截：找不到 Windows 目录")?)
                .join("System32");
        if let Some(dir) = home_dir() {
            let mut cmd = phone::command(&system.join("OpenSSH/ssh.exe"));
            home_coach::configure(&mut cmd, dir).map_err(|e| format!("本机拦截：{e}"))?;
            return Self::spawn(cmd, true, id).map_err(|e| format!("本机拦截：{e}"));
        }
        Self::launch_at(system.join("wsl.exe"))
    }
    fn launch_at(wsl: PathBuf) -> Res<Self> {
        let mut cmd = phone::command(&wsl);
        cmd.args([
            "--cd",
            "/tmp",
            "--exec",
            "/bin/bash",
            "-lc",
            "exec node -e \"$1\"",
            "voicelink",
            include_str!("../coach.cjs"),
        ]);
        Self::spawn(cmd, false, None).map_err(|e| format!("本机拦截：{e}"))
    }
    fn spawn(mut cmd: std::process::Command, remote: bool, id: Option<&str>) -> Res<Self> {
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| {
                if remote {
                    "无法启动 Windows OpenSSH 客户端。"
                } else {
                    "无法启动 WSL。请检查默认发行版、Node.js 和 Codex。"
                }
            })?;
        let mut writer = child.stdin.take().ok_or(LOST)?;
        let reader = BufReader::new(child.stdout.take().ok_or(LOST)?);
        let (input, frames) = mpsc::channel::<Vec<u8>>();
        let (tx, replies) = mpsc::channel();
        let failed = tx.clone();
        thread::spawn(move || {
            for frame in frames {
                if writer.write_all(&frame).is_err() {
                    let _ = failed.send(Err(LOST.into()));
                    break;
                }
            }
        });
        let (handshake, ready) = mpsc::channel();
        // Drain login banners concurrently even while writing a large dual audio request.
        thread::spawn(move || {
            let mut lines = reader.split(b'\n');
            if remote {
                let compatible =
                    matches!(lines.next(), Some(Ok(line)) if line == home_coach::READY.as_bytes());
                let _ = handshake.send(compatible);
                if !compatible {
                    return;
                }
            }
            for line in lines {
                let Ok(line) = line else { break };
                if let Some(json) = line.strip_prefix(b"VL1 ") {
                    if tx.send(voicelink_studio::coach_result(json)).is_err() {
                        return;
                    }
                }
            }
            let _ = tx.send(Err(LOST.into()));
        });
        let mut bridge = Self {
            remote,
            child,
            input: Some(input),
            replies,
        };
        if remote {
            if let Err(error) = home_coach::wait_for_host(ready, || {
                FLIGHT.lock().map_or(true, |state| {
                    state
                        .current
                        .as_ref()
                        .is_some_and(|f| Some(f.id.as_str()) == id && f.cancelled)
                })
            }) {
                let _ = bridge.child.kill();
                return Err(error);
            }
        }
        Ok(bridge)
    }
    fn request(&self, packet: Value, recheck: impl FnOnce() -> Res<()>) -> Res<Value> {
        let forget = packet.get("forget").is_some();
        if self.remote && packet["lesson"]["要求原会话"] == true {
            let mut check =
                serde_json::to_vec(&serde_json::json!({"probe":packet["session"]})).map_err(err)?;
            check.push(b'\n');
            self.input
                .as_ref()
                .ok_or(EXPIRED)?
                .send(check)
                .map_err(|_| EXPIRED)?;
            let retained = self
                .replies
                .recv_timeout(Duration::from_secs(12))
                .map_err(|_| EXPIRED)?
                .map_err(|_| EXPIRED)?;
            if retained["retained"] != true {
                return Ok(serde_json::json!({"ended":true,"error":EXPIRED}));
            }
        }
        let mut frame = serde_json::to_vec(&packet).map_err(err)?;
        frame.push(b'\n');
        let tx = self.input.as_ref().ok_or(LOST)?;
        if self.remote {
            if let Err(reason) = recheck() {
                // No material written. Keep the original bridge and its active rooms.
                return Ok(
                    serde_json::json!({"ended":false,"error":format!("本机拦截：{reason}")}),
                );
            }
        }
        if packet["lesson"]["protocol"] == "studio.v2" {
            let mut slot = FLIGHT.lock().map_err(err)?;
            let f = slot
                .current
                .as_mut()
                .filter(|f| packet["lesson"]["requestId"] == f.id)
                .ok_or(LOST)?;
            if f.cancelled {
                return Ok(stopped_before_submission());
            }
            tx.send(frame).map_err(|_| LOST)?;
            f.writer = Some(tx.clone());
        } else {
            tx.send(frame).map_err(|_| LOST)?;
        }
        let result = self
            .replies
            .recv_timeout(Duration::from_secs(135))
            .map_err(|_| LOST)??;
        if result["ended"].is_boolean() && result["error"].is_string() {
            return Ok(result);
        }
        if let Some(message) = result["error"].as_str() {
            return Err(message.to_owned());
        }
        if (forget && result["ok"] != true) || (!forget && !result["advice"].is_object()) {
            return Err(LOST.into());
        }
        Ok(result)
    }
}
impl Drop for Bridge {
    fn drop(&mut self) {
        self.input.take(); // EOF lets the Node bridge reap its server and remove its directory.
        for _ in 0..40 {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[test]
fn cancellation_before_and_during_packaging_is_request_scoped() {
    let id = "00000000-0000-0000-0000-000000000001";
    let other = "00000000-0000-0000-0000-000000000002";
    assert!(coach_cancel(id.to_owned()).unwrap());
    assert!(reserve(id).unwrap().is_none());
    assert_eq!(stopped_before_submission()["submitted"], false);
    let guard = reserve(other).unwrap().unwrap();
    assert!(!coach_cancel(id.to_owned()).unwrap());
    assert!(!FLIGHT.lock().unwrap().current.as_ref().unwrap().cancelled);
    assert!(coach_cancel(other.to_owned()).unwrap());
    assert!(FLIGHT.lock().unwrap().current.as_ref().unwrap().cancelled);
    drop(guard);
    assert!(FLIGHT.lock().unwrap().current.is_none());
}

#[test]
fn missing_wsl_is_a_local_rejection() {
    let dir = tempfile::tempdir().unwrap();
    let failure = Bridge::launch_at(dir.path().join("absent.exe"))
        .err()
        .unwrap();
    assert!(failure.starts_with("本机拦截：无法启动 WSL"));
}

pub fn stop() {
    // Exiting with a turn in flight closes inherited pipes when the process exits.
    if let Ok(mut slot) = BRIDGE.try_lock() {
        *slot = None;
    }
}

pub fn run(packet: Value, recheck: impl FnOnce() -> Res<()>) -> Res<Value> {
    let mut slot = BRIDGE.lock().map_err(err)?;
    if let Some(service) = slot.as_mut() {
        if !matches!(service.child.try_wait(), Ok(None)) {
            *slot = None
        }
    }
    if slot.is_none() {
        if packet.get("forget").is_some() {
            return Ok(serde_json::json!({"ok":true}));
        }
        if uses_home() && packet["lesson"]["要求原会话"] == true {
            return Err(EXPIRED.into());
        }
        *slot = Some(Bridge::launch(packet["lesson"]["requestId"].as_str())?);
    }
    let result = slot.as_ref().ok_or(LOST)?.request(packet, recheck);
    if let Ok(value) = &result {
        if let Some(error) = value["error"].as_str() {
            return Err(error.to_owned());
        }
    }
    if result.is_err() {
        *slot = None
    }
    result
}
