use crate::{mic, phone};
use serde_json::{json, Value};
use std::{
    env, fs,
    io::Write,
    path::PathBuf,
    process::Stdio,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, State,
};
use voicelink_studio::{err, now, Entry, Library, Res};
pub(crate) struct Studio {
    library: Mutex<Library>,
    pub(crate) root: PathBuf,
    project: Option<PathBuf>,
    bin: PathBuf,
    verify: bool,
    verify_coach: bool,
    verify_lesson: bool,
    mic: Mutex<Option<mic::Recording>>,
    owned: AtomicBool,
    receiver: Mutex<()>,
}
impl Studio {
    fn db(&self) -> Res<std::sync::MutexGuard<'_, Library>> {
        self.library.lock().map_err(err)
    }
    fn start_receiver(&self, mode: &str) -> Res<Value> {
        let _guard = self.receiver.lock().map_err(err)?;
        if !matches!(mode, "lan" | "both" | "tailscale") {
            return Err("无效网络".into());
        }
        if phone::status()["state"] == "off" {
            phone::start(&self.bin, &self.root, mode)?;
            self.owned.store(true, Ordering::Release);
        }
        self.db()?.put("network", mode)?;
        Ok(phone::status())
    }
}
#[tauri::command]
async fn boot(state: State<'_, Studio>) -> Res<Value> {
    let (prefs, rows, mode) = {
        let db = state.db()?;
        let prefs = db.preferences()?;
        // The webview resolves course recovery before requesting the initial scan.
        (prefs, db.list()?, db.get("network")?)
    };
    let samples = state.root.join("samples");
    if !samples.join("morning.wav").is_file() || !samples.join("actor0.wav").is_file() {
        let _ = phone::command(&phone::powershell())
            .env("VL_HOME", &state.root)
            .env("VL_SAMPLES", include_str!("../samples.json"))
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                include_str!("../samples.ps1"),
            ])
            .status();
    }
    let available = fs::read_dir(samples)
        .map_err(err)?
        .flatten()
        .filter_map(|f| {
            let path = f.path();
            if path.extension()?.to_str()? != "wav" {
                return None;
            }
            Some(path.file_stem()?.to_string_lossy().into_owned())
        })
        .collect::<Vec<_>>();
    if !state.verify {
        if let Some(ref net) = mode {
            if net != "off" {
                let _ = state.start_receiver(net);
            }
        } else {
            let running = phone::status();
            if running["state"] != "off" {
                let mode = match running["mode"].as_str() {
                    Some(m @ ("both" | "lan" | "tailscale")) => m,
                    _ => "tailscale",
                };
                state.db()?.put("network", mode)?;
            }
        }
    }
    Ok(
        json!({"prefs":prefs,"rows":rows,"samples":available,"homeCoach":crate::coach::uses_home(),"verify":state.verify,"verifyCoach":state.verify_coach,"verifyLesson":state.verify_lesson,"root":state.root}),
    )
}
#[tauri::command]
fn save_settings(state: State<'_, Studio>, data: String) -> Res<()> {
    if data.len() > 4_000_000 || !serde_json::from_str::<Value>(&data).is_ok_and(|v| v.is_object())
    {
        return Err("无法保存设置".into());
    }
    state.db()?.put("prefs", &data)
}
#[tauri::command]
async fn sync_library(state: State<'_, Studio>, lesson: String, full: bool) -> Res<Value> {
    Ok(state.db()?.scan(state.project.as_deref(), full, &lesson))
}
#[tauri::command]
fn import_audio(state: State<'_, Studio>, request: Request<'_>) -> Res<Value> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少音频数据".into());
    };
    let len = u32::from_le_bytes(
        bytes
            .get(..4)
            .ok_or("缺少文件头")?
            .try_into()
            .map_err(err)?,
    ) as usize;
    if len > 8192 || bytes.len() < 4 + len {
        return Err("录音信息错误".into());
    }
    let mut entry: Entry = serde_json::from_slice(&bytes[4..4 + len]).map_err(err)?;
    entry.source = "导入".to_owned();
    entry.time = now();
    let (item, new) = state.db()?.insert(&bytes[4 + len..], entry)?;
    Ok(json!({"item":item,"added":new}))
}
#[tauri::command]
async fn audio_data(state: State<'_, Studio>, id: String) -> Res<Response> {
    let data = if let Some(name) = id.strip_prefix("ref-") {
        if name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Err("参考音无效".into());
        }
        fs::read(state.root.join("samples").join(format!("{name}.wav"))).map_err(err)?
    } else {
        state.db()?.read(&id)?
    };
    Ok(Response::new(data))
}
#[tauri::command]
fn coach_read(state: State<'_, Studio>) -> Res<Option<String>> {
    state.db()?.get("coach.v1")
}
#[tauri::command]
fn learning_start(state: State<'_, Studio>) -> Res<Value> {
    let db = state.db()?;
    Ok(json!({"catalog":db.lesson_catalog()?, "desk":db.get("teaching.v2")?}))
}
#[tauri::command]
fn learning_read(state: State<'_, Studio>, id: String) -> Res<String> {
    state.db()?.lesson_read(&id)
}
#[tauri::command]
fn learning_save(state: State<'_, Studio>, data: String, desk: bool) -> Res<()> {
    if !desk {
        return state.db()?.lesson_save(&data);
    }
    if data.len() > 16_000_000
        || !serde_json::from_str::<Value>(&data)
            .is_ok_and(|v| v["version"] == 2 && v["custom"].is_array() && v["profiles"].is_object())
    {
        return Err("学习档案过大或格式不正确，原记录已保留".into());
    }
    state.db()?.put("teaching.v2", &data)
}
#[tauri::command]
fn coach_save(state: State<'_, Studio>, data: String) -> Res<()> {
    if data.len() > 16_000_000 || !serde_json::from_str::<Value>(&data).is_ok_and(|v| v.is_object())
    {
        return Err("课堂记录过大或格式错误".into());
    }
    state.db()?.put("coach.v1", &data)
}
#[tauri::command]
async fn coach_forget(teacher: String, key: Option<String>) -> Res<()> {
    if teacher.is_empty()
        || teacher.len() > 64
        || key.as_ref().is_some_and(|k| k.is_empty() || k.len() > 64)
    {
        return Err("课堂标识无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::coach::run(json!({"forget":teacher,"key":key}), || Ok(()))
    })
    .await
    .map_err(err)??;
    Ok(())
}
static APPROVAL: crate::home_coach::Approval = crate::home_coach::Approval::new();

#[tauri::command]
fn guide_revoke() {
    APPROVAL.revoke();
}

#[tauri::command]
async fn guide_ready(app: tauri::AppHandle, receipt: Option<String>) -> Res<()> {
    check_guide(&app, receipt.as_deref())?;
    if crate::coach::uses_home() {
        APPROVAL.arm();
    }
    Ok(())
}

fn check_guide(app: &tauri::AppHandle, receipt: Option<&str>) -> Res<()> {
    if let Some(expected) = receipt {
        // Reject a second upload even if its file has not been written yet.
        if phone::status()["receipt"].as_str() != Some(expected) {
            return Err("上传或配对发生变化，已暂停送审。".into());
        }
    }
    let view = app.get_webview_window("main").ok_or("练习室不可用")?;
    if !view.is_visible().map_err(err)? || view.is_minimized().map_err(err)? {
        return Err("练习室已隐藏，送审已暂停。".into());
    }
    Ok(())
}
#[tauri::command]
async fn coach_ask(
    app: tauri::AppHandle,
    state: State<'_, Studio>,
    request: Request<'_>,
) -> Res<Value> {
    if state.verify && !state.verify_coach && !state.verify_lesson {
        return Err("验证模式不发送请求".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少教学请求".into());
    };
    let approval = APPROVAL.current();
    let voicelink_studio::CoachFrame::Ready(mut packet, reservation) =
        voicelink_studio::reserve_and_pack(bytes, crate::coach::reserve)?
    else {
        return Ok(crate::coach::stopped_before_submission());
    };
    let source = packet
        .as_object_mut()
        .and_then(|obj| obj.remove("guidedSource"));
    let receipt = source
        .as_ref()
        .and_then(Value::as_str)
        .filter(|id| !matches!(*id, "mic" | "saved"))
        .map(str::to_owned);
    if source.is_some() {
        check_guide(&app, receipt.as_deref()).map_err(|e| format!("本机拦截：{e}"))?;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _flight = reservation;
        crate::coach::run(packet, || {
            if source.is_some() {
                check_guide(&app, receipt.as_deref())?;
                APPROVAL.consume(approval)?;
            }
            Ok(())
        })
    })
    .await
    .map_err(err)?
}
#[tauri::command]
fn measurement_cache(state: State<'_, Studio>) -> Res<Value> {
    state.db()?.measurements()
}
#[tauri::command]
async fn measure_audio(state: State<'_, Studio>, request: Request<'_>) -> Res<Value> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少分析音频".into());
    };
    if bytes.len() <= 64 || bytes.len() > 64 + 120 * 24000 * 4 || bytes.len() % 4 != 0 {
        return Err("仅支持 120 秒以内的录音".into());
    }
    // Fixed-size SHA-256 header. Built-in samples are never cached in the library.
    let id = std::str::from_utf8(&bytes[..64])
        .map_err(err)?
        .trim()
        .to_owned();
    if !id.is_empty() && (id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit())) {
        return Err("录音标识无效".into());
    }
    let worker = state.bin.join("analysis-bin/analysis-bin.exe");
    let pcm = bytes[64..].to_vec();
    let report = tauri::async_runtime::spawn_blocking(move || -> Res<Value> {
        let mut child = phone::command(&worker)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("无法启动本地分析组件：{e}"))?;
        let sent = child.stdin.take().ok_or("分析管道不可用")?.write_all(&pcm);
        let output = child.wait_with_output().map_err(err)?;
        if !output.status.success() {
            return Err(format!(
                "本地分析未完成（{}），请重试或检查安装文件",
                output.status
            ));
        }
        sent.map_err(err)?;
        serde_json::from_slice(&output.stdout).map_err(err)
    })
    .await
    .map_err(err)??;
    if !id.is_empty() {
        state.db()?.cache_measurement(&id, &report)?;
    }
    Ok(report)
}
#[tauri::command]
fn input_devices() -> Res<Vec<String>> {
    mic::devices()
}
#[tauri::command]
async fn record_start(state: State<'_, Studio>, device: String) -> Res<()> {
    let mut mic = state.mic.lock().map_err(err)?;
    if mic.is_some() {
        return Err("录音已开始".into());
    }
    *mic = Some(mic::start(device)?);
    Ok(())
}
#[tauri::command]
fn record_level(state: State<'_, Studio>) -> Res<(f32, f64)> {
    Ok(state
        .mic
        .lock()
        .map_err(err)?
        .as_ref()
        .ok_or("没有录音")?
        .meter())
}
#[tauri::command]
fn record_cancel(state: State<'_, Studio>) -> Res<()> {
    let recording = state.mic.lock().map_err(err)?.take().ok_or("没有录音")?;
    drop(recording);
    Ok(())
}
#[tauri::command]
async fn record_finish(state: State<'_, Studio>, lesson: String) -> Res<Entry> {
    let recording = state.mic.lock().map_err(err)?.take().ok_or("录音未开始")?;
    let bytes = recording.finish()?;
    let e = Entry {
        id: String::new(),
        name: "电脑录音".into(),
        source: "电脑".into(),
        lesson,
        time: now(),
        duration: 0.,
        suffix: "wav".into(),
        reference: false,
    };
    Ok(state.db()?.insert(&bytes, e)?.0)
}
#[tauri::command]
async fn device(state: State<'_, Studio>, action: String) -> Res<Value> {
    if state.verify && action != "status" {
        return Err("验证模式".into());
    }
    match action.as_str() {
        "status" => Ok(phone::status()),
        "stop" | "revoke" => {
            let _guard = state.receiver.lock().map_err(err)?;
            phone::admin(&action)?;
            if action == "stop" {
                state.db()?.put("network", "off")?;
                state.owned.store(false, Ordering::Release);
                return Ok(json!({"state":"off","routes":[]}));
            }
            Ok(phone::status())
        }
        mode => state.start_receiver(mode),
    }
}
#[tauri::command]
fn reveal(state: State<'_, Studio>, id: Option<String>) -> Res<()> {
    let dir = state.root.join("audio");
    let mut c =
        phone::command(&PathBuf::from(env::var_os("SystemRoot").unwrap()).join("explorer.exe"));
    if let Some(key) = id {
        let e = state.db()?.find(&key)?.ok_or("录音不存在")?;
        c.arg(format!(
            "/select,{}",
            dir.join(format!("{}.{}", e.id, e.suffix)).display()
        ));
    } else {
        c.arg(dir);
    }
    c.spawn().map_err(err)?;
    Ok(())
}
#[tauri::command]
fn diagnostics(state: State<'_, Studio>, report: Value) -> Res<()> {
    let out = json!({"version":env!("CARGO_PKG_VERSION"),"ts":now(),"homeCoach":crate::coach::uses_home(),"verify":state.verify,"ui":report});
    fs::write(
        state.root.join("startup.json"),
        serde_json::to_vec(&out).map_err(err)?,
    )
    .map_err(err)
}
fn show(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
pub fn run() {
    let args = env::args_os().collect::<Vec<_>>();
    let verify = args.iter().any(|s| s == "--verify");
    let root = if verify {
        env::temp_dir().join(format!("VoiceLink-verify-{}", std::process::id()))
    } else {
        PathBuf::from(env::var_os("LOCALAPPDATA").unwrap()).join("VoiceLink/Studio")
    };
    let mut builder = tauri::Builder::default();
    if !verify {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
    }
    let reporter = root.clone();
    let result = builder
        .setup(move |app| {
            let db = Library::open(root.clone())?;
            if let Some(idx) = args.iter().position(|v| v == "--import-project") {
                let project = PathBuf::from(args.get(idx + 1).ok_or("未指定旧项目目录")?);
                if !project.is_absolute()
                    || !project.join("mobile_probe/receiver.py").is_file()
                    || !project.join("voice_coach/server.py").is_file()
                {
                    return Err("旧版项目目录无法识别".into());
                }
                db.put("project", &project.to_string_lossy())?;
            }
            let project = db.get("project")?.map(PathBuf::from);
            app.manage(Studio {
                library: Mutex::new(db),
                root,
                project,
                bin: app.path().resource_dir()?,
                verify,
                verify_coach: verify && args.iter().any(|s| s == "--verify-coach"),
                verify_lesson: verify && args.iter().any(|s| s == "--verify-lesson"),
                mic: Mutex::new(None),
                owned: AtomicBool::new(false),
                receiver: Mutex::new(()),
            });
            let open = MenuItem::with_id(app, "open", "打开声线练习室", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "exit", "退出 VoiceLink", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("VoiceLink · 声线练习室")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show(app),
                    "exit" => {
                        if app.state::<Studio>().mic.lock().unwrap().is_some() {
                            show(app)
                        } else {
                            app.exit(0)
                        }
                    }
                    _ => (),
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show(tray.app_handle())
                    }
                })
                .build(app)?;
            if !verify {
                show(app.handle())
            }
            Ok(())
        })
        .on_window_event(|w, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                guide_revoke();
                if let Some(view) = w.get_webview_window("main") {
                    let _ = view.eval(
                        "if(typeof pauseGuide==='function')pauseGuide('窗口已关闭，已暂停送审。');if(typeof Learn==='object')Learn.pause('窗口已关闭，自动提交已暂停。')",
                    );
                }
                if w.state::<Studio>().mic.lock().unwrap().is_none() {
                    let _ = w.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            crate::board::native::courseware,
            boot,
            save_settings,
            sync_library,
            import_audio,
            audio_data,
            measurement_cache,
            coach_read,
            learning_start,
            learning_read,
            learning_save,
            coach_save,
            coach_ask,
            crate::coach::coach_cancel,
            guide_ready,
            guide_revoke,
            coach_forget,
            measure_audio,
            input_devices,
            record_start,
            record_level,
            record_finish,
            record_cancel,
            device,
            reveal,
            diagnostics,
            verify_end
        ])
        .build(tauri::generate_context!());
    match result {
        Ok(app) => app.run(|handle, event| {
            if let tauri::RunEvent::Exit = event {
                crate::coach::stop();
                if handle.state::<Studio>().owned.load(Ordering::Acquire) {
                    let _ = phone::admin("stop");
                }
            }
        }),
        Err(e) => {
            let _ = fs::create_dir_all(&reporter);
            let _ = fs::write(reporter.join("startup-error.txt"), err(e));
            std::process::exit(1)
        }
    }
}
#[tauri::command]
fn verify_end(app: tauri::AppHandle, state: State<'_, Studio>) {
    if state.verify {
        app.exit(0)
    }
}
