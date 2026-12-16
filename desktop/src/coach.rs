use crate::phone;
use serde_json::Value;
use std::{env, io::Write, path::PathBuf, process::Stdio};
use voicelink_studio::{err, Res};

pub fn run(packet: Value) -> Res<Value> {
    let wsl = PathBuf::from(env::var_os("SystemRoot").ok_or("找不到 Windows 目录")?)
        .join("System32/wsl.exe");
    // Only this packaged bridge is an argument. No user data, paths or tokens on the command line.
    let mut child = phone::command(&wsl)
        .args([
            "--cd",
            "/tmp",
            "--exec",
            "/bin/bash",
            "-lc",
            "exec node -e \"$1\"",
            "voicelink",
            include_str!("../coach.cjs"),
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "无法启动 WSL。请检查默认发行版、Node.js 和 Codex。")?;
    let data = serde_json::to_vec(&packet).map_err(err)?;
    let written = child.stdin.take().ok_or("无法写入请求")?.write_all(&data);
    let output = child.wait_with_output().map_err(err)?;
    if written.is_err() || !output.status.success() {
        return Err("无法连接老师。请确认默认 WSL 中的 Node.js 与 Codex 已安装且已登录。".into());
    }
    let result: Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| "未收到可用的回复，请检查 WSL 中的 Codex。")?;
    if let Some(message) = result["error"].as_str() {
        return Err(message.to_owned());
    }
    if !result["advice"].is_object() {
        return Err("老师返回的内容不完整".into());
    }
    Ok(result)
}
