use serde_json::{json, Value};
use std::{
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};
use voicelink_studio::{err, Res};

const URL: &str = "http://127.0.0.1:18774";
pub fn command(path: &Path) -> Command {
    let mut c = Command::new(path);
    c.creation_flags(0x08000000);
    c
}
fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(3))
        .redirects(0)
        .build()
}
fn page() -> Res<String> {
    let html = agent()
        .get(&format!("{URL}/"))
        .call()
        .map_err(err)?
        .into_string()
        .map_err(err)?;
    if !html.contains("<title>VoiceLink 0.3") {
        return Err("本机端口已被其他程序使用".into());
    }
    Ok(html)
}
fn between<'a>(s: &'a str, a: &str, b: &str) -> Option<&'a str> {
    Some(s.split_once(a)?.1.split_once(b)?.0)
}
pub fn status() -> Value {
    let Ok(html) = page() else {
        return json!({"state":"off","routes":[]});
    };
    parse_status(html)
}
fn parse_status(html: String) -> Value {
    let qr = between(&html, "data:image/png;base64,", "\"").filter(|s| {
        s.len() < 120000
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c))
    });
    let mode = between(&html, "name=\"network-mode\" content=\"", "\"").unwrap_or("legacy");
    let state = if html.contains("<b></b>") {
        "waiting"
    } else if qr.is_some() {
        "ready"
    } else if html.contains("最近在线 ·") {
        "online"
    } else {
        "paired"
    };
    let routes = between(&html, "<b>", "</b>")
        .unwrap_or("")
        .split(" · ")
        .collect::<Vec<_>>();
    json!({"state":state,"receipt":between(&html,"name=\"take-receipt\" content=\"","\""),"mode":mode,"routes":routes,"via":between(&html,"最近在线 · ","</h2>"),"qr":qr,"last":between(&html,"<p>最近收到 ","</p>")})
}
pub fn admin(action: &str) -> Res<()> {
    if !matches!(action, "revoke" | "stop") {
        return Err("无效设备操作".into());
    }
    let html = page()?;
    let nonce = between(&html, "name=\"nonce\" value=\"", "\"").ok_or("请刷新配对状态")?;
    agent()
        .post(&format!("{URL}/{action}"))
        .set("Origin", URL)
        .send_string(&format!("nonce={nonce}"))
        .map_err(err)?;
    Ok(())
}
pub fn powershell() -> PathBuf {
    PathBuf::from(std::env::var_os("SystemRoot").unwrap())
        .join("System32/WindowsPowerShell/v1.0/powershell.exe")
}
fn tailscale() -> PathBuf {
    PathBuf::from(std::env::var_os("ProgramFiles").unwrap()).join("Tailscale/tailscale.exe")
}
pub fn start(bin: &Path, root: &Path, mode: &str) -> Res<()> {
    if page().is_ok() {
        return Ok(());
    }
    let mut c = command(&bin.join("receiver-bin/receiver-bin.exe"));
    c.arg("--dir").arg(root.join("audio"));
    if matches!(mode, "tailscale" | "both") {
        let ts = tailscale();
        if !ts.is_file() && mode == "tailscale" {
            return Err("电脑未安装 Tailscale，可使用家庭网络模式".into());
        }
        if ts.is_file() || mode == "both" {
            c.arg("--tailscale").arg(ts);
        }
    }
    if matches!(mode, "lan" | "both") {
        c.arg("--auto-lan");
    }
    let mut p = c.spawn().map_err(err)?;
    for _ in 0..30 {
        if page().is_ok() {
            return Ok(());
        }
        if p.try_wait().map_err(err)?.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(260));
    }
    Err("接收端未能启动，请检查网络、端口或 Tailscale 登录状态".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_only_local_receipt_metadata() {
        let receipt = format!(
            "{}:1:1:1700000000000:{}",
            "a".repeat(24),
            "0".repeat(63) + "1"
        );
        let page = format!(r#"<meta name="take-receipt" content="{receipt}"><b>家庭局域网</b>"#);
        let status = parse_status(page);
        assert_eq!(status["state"], "paired");
        assert_eq!(status["receipt"], receipt);
        assert!(parse_status("<b>旧版</b>".into())["receipt"].is_null());
    }
}
