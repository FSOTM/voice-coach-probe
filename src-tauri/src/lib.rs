use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, net::Ipv4Addr, time::Duration};
use tauri::{plugin::PluginHandle, Manager};

struct Studio(PluginHandle<tauri::Wry>);

#[derive(Serialize, Deserialize)]
struct Connection {
    host: Ipv4Addr,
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

fn client(c: &Connection) -> Result<reqwest::Client, String> {
    if !c.host.is_private()
        || c.token.len() != 64
        || !c.token.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("无效的局域网配对信息".into());
    }
    let ca = STANDARD.decode(&c.ca).map_err(|_| "证书格式不正确")?;
    let cert = reqwest::Certificate::from_der(&ca).map_err(|_| "无法读取证书")?;
    reqwest::Client::builder()
        .no_proxy()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .tls_built_in_root_certs(false)
        .add_root_certificate(cert)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

async fn request(c: &Connection, route: &str, data: Vec<u8>) -> Result<Value, String> {
    let resp = client(c)?
        .post(format!("https://{}:18773/{}", c.host, route))
        .bearer_auth(&c.token)
        .body(data)
        .send()
        .await
        .map_err(|_| "连接失败，请检查同一局域网、电脑接收端和配对证书")?;
    if !resp.status().is_success() {
        return Err(format!(
            "电脑拒绝请求（{}），请检查配对是否过期",
            resp.status()
        ));
    }
    resp.json().await.map_err(|_| "回执无效".into())
}

#[tauri::command]
async fn studio(
    app: tauri::AppHandle,
    action: String,
    ticket: Option<String>,
) -> Result<Value, String> {
    let plugin = &app.state::<Studio>().0;
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let audio = cache.join("voice.wav");
    let config = cache.join("paired.json");
    if matches!(action.as_str(), "pair" | "send") {
        plugin
            .run_mobile_plugin_async::<Value>("network", json!({}))
            .await
            .map_err(|e| e.to_string())?;
    }
    match action.as_str() {
        "start" | "play" | "scan" => plugin
            .run_mobile_plugin_async(&action, json!({}))
            .await
            .map_err(|e| e.to_string()),
        "finish" => {
            let v: Value = plugin
                .run_mobile_plugin_async("finish", json!({}))
                .await
                .map_err(|e| e.to_string())?;
            let raw = cache.join("voice.pcm");
            if v["path"].as_str() != raw.to_str() {
                return Err("录音目录不匹配".into());
            }
            let pcm = fs::read(&raw).map_err(|e| e.to_string())?;
            let data = wav(&pcm)?;
            let peak = pcm
                .chunks_exact(2)
                .map(|x| i16::from_le_bytes([x[0], x[1]]).unsigned_abs())
                .max()
                .unwrap_or(0);
            let tmp = cache.join("recording.part");
            fs::write(&tmp, &data)
                .and_then(|_| fs::rename(&tmp, &audio))
                .map_err(|e| e.to_string())?;
            let _ = fs::remove_file(raw);
            Ok(json!({"seconds":pcm.len() as f64/96000.,"peak":peak,"sha256":digest(&data)}))
        }
        "status" => Ok(json!({"audio":audio.is_file(),"paired":config.is_file()})),
        "pair" => {
            let mut c: Connection = serde_json::from_str(ticket.as_deref().unwrap_or(""))
                .map_err(|_| "请扫描练习室局域网验证版二维码")?;
            let reply = request(&c, "pair", vec![]).await?;
            c.token = reply["session"].as_str().ok_or("配对回执无效")?.to_owned();
            client(&c)?;
            fs::write(config, serde_json::to_vec(&c).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
            Ok(json!({"host":c.host}))
        }
        "send" => {
            let c: Connection = serde_json::from_slice(&fs::read(config).map_err(|_| "请先扫码")?)
                .map_err(|_| "请重新配对")?;
            let data = fs::read(audio).map_err(|_| "请先录音")?;
            let hash = digest(&data);
            let reply = request(&c, "take", data).await?;
            if reply["sha256"] != hash {
                return Err("校验失败，请重试".into());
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
                    app.manage(Studio(
                        api.register_android_plugin("io.voicecoach.probe", "StudioPlugin")?,
                    ));
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![studio])
        .run(tauri::generate_context!())
        .expect("VoiceProbe startup failed")
}
