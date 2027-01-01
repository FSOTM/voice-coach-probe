//! An optional, fixed-purpose SSH transport. No shell, password prompt or
//! user SSH configuration. Never fall back to a different account on failure.
use serde::Deserialize;
use std::{
    fs,
    net::Ipv4Addr,
    path::Path,
    process::Command,
    sync::{
        mpsc::{Receiver, RecvTimeoutError},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use voicelink_studio::Res;

// A guided send can be revoked while waiting for the host. Re-arming
// never authorizes an older request, even after returning to the same view.
pub struct Approval(Mutex<Option<Arc<()>>>);
impl Approval {
    pub const fn new() -> Self {
        Self(Mutex::new(None))
    }
    pub fn arm(&self) {
        *self.0.lock().unwrap() = Some(Arc::new(()));
    }
    pub fn revoke(&self) {
        self.0.lock().unwrap().take();
    }
    pub fn current(&self) -> Option<Arc<()>> {
        self.0.lock().unwrap().clone()
    }
    pub fn consume(&self, ticket: Option<Arc<()>>) -> Res<()> {
        let mut slot = self.0.lock().unwrap();
        if matches!((&*slot, ticket), (Some(a), Some(b)) if Arc::ptr_eq(a, &b)) {
            slot.take();
            return Ok(());
        }
        Err("自动提交已暂停，材料未发送。".into())
    }
}

pub const READY: &str = concat!("VL_HOME ", env!("CARGO_PKG_VERSION"));
const CONFIG: &str = "主机教学配置不完整，请检查 HomeCoach 文件夹并重启。";

pub fn configured(path: &Path) -> bool {
    !matches!(fs::symlink_metadata(path), Err(e) if e.kind() == std::io::ErrorKind::NotFound)
}

pub fn wait_for_host(ready: Receiver<bool>, cancelled: impl Fn() -> bool) -> Res<()> {
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(15) {
        if cancelled() {
            return Err("已取消连接，材料未发送。".into());
        }
        match ready.recv_timeout(Duration::from_millis(100)) {
            Ok(true) => return Ok(()),
            Err(RecvTimeoutError::Timeout) => continue,
            _ => break,
        }
    }
    Err("未连上匹配的教学主机，请检查主机、Tailscale 和两端版本。本轮未发送。".into())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Host {
    address: Ipv4Addr,
    user: String,
}

pub fn configure(cmd: &mut Command, dir: &Path) -> Res<()> {
    let data = fs::read(dir.join("host.json")).map_err(|_| CONFIG)?;
    let Host { address, user } = serde_json::from_slice(&data).map_err(|_| CONFIG)?;
    let [a, b, _, _] = address.octets();
    if a != 100
        || !(64..=127).contains(&b)
        || user.is_empty()
        || user.len() > 64
        || user.starts_with('-')
        || !user
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        || !dir.join("identity").is_file()
        || !dir.join("known_hosts").is_file()
    {
        return Err(CONFIG.into());
    }
    cmd.current_dir(dir)
        .args([
            "-F",
            "none",
            "-T",
            "-oBatchMode=yes",
            "-oIdentitiesOnly=yes",
            "-oIdentityAgent=none",
            "-oPreferredAuthentications=publickey",
            "-oStrictHostKeyChecking=yes",
            "-oUpdateHostKeys=no",
            "-oUserKnownHostsFile=./known_hosts",
            "-oGlobalKnownHostsFile=none",
            "-oClearAllForwardings=yes",
            "-oConnectTimeout=10",
            "-oServerAliveInterval=15",
            "-oServerAliveCountMax=3",
            "-i",
            "./identity",
            "-p",
            "18779",
            "-l",
        ])
        .arg(user)
        .arg(address.to_string())
        .arg("voicelink");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hidden_or_rearmed_during_connection_never_releases_old_audio() {
        let gate = Approval::new();
        gate.arm();
        let waiting = gate.current();
        gate.revoke();
        assert!(gate.consume(waiting.clone()).is_err());
        gate.arm();
        let next = gate.current();
        assert!(gate.consume(waiting).is_err());
        assert!(gate.consume(next.clone()).is_ok());
        assert!(gate.consume(next).is_err());
        assert!(gate.consume(None).is_err());
    }

    #[test]
    fn no_handshake_no_upload() {
        for matched in [true, false] {
            let (tx, rx) = std::sync::mpsc::channel();
            tx.send(matched).unwrap();
            assert_eq!(wait_for_host(rx, || false).is_ok(), matched);
        }
        let (tx, rx) = std::sync::mpsc::channel();
        assert!(wait_for_host(rx, || true).unwrap_err().contains("取消"));
        assert!(tx.send(true).is_err());
        let (tx, rx) = std::sync::mpsc::channel();
        drop(tx);
        assert!(wait_for_host(rx, || false).is_err());
    }

    #[test]
    fn only_pinned_tailnet_ssh_with_a_dedicated_identity() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        assert!(configured(dir));
        assert!(!configured(&dir.join("missing")));
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("missing"), dir.join("link")).unwrap();
            assert!(configured(&dir.join("link")));
        }
        let config = dir.join("host.json");
        let valid = r#"{"user":"teacher","address":"100.64.0.2"}"#;
        fs::write(&config, valid).unwrap();
        let mut cmd = Command::new("ssh");
        assert!(configure(&mut cmd, dir).is_err());
        fs::write(dir.join("identity"), "").unwrap();
        assert!(configure(&mut cmd, dir).is_err());
        fs::write(dir.join("known_hosts"), "").unwrap();
        for raw in [
            valid.replace("100.64", "100.128"),
            valid.replace("100.64", "100.63"),
            valid.replace("100.64.0.2", "example.org"),
            valid.replace("teacher", "-oProxyCommand"),
            valid.replace("teacher", "a@b"),
            valid.replace("teacher", "a b"),
            valid.replace("teacher", ""),
            valid.replace('{', r#"{"command":"anything","#),
        ] {
            fs::write(&config, raw).unwrap();
            assert!(configure(&mut cmd, dir).is_err());
        }
        assert_eq!(cmd.get_args().count(), 0);
        fs::write(&config, valid).unwrap();
        configure(&mut cmd, dir).unwrap();
        let args: Vec<_> = cmd.get_args().map(|v| v.to_str().unwrap()).collect();
        assert!(args.starts_with(&["-F", "none", "-T"]));
        assert!(args.contains(&"-oStrictHostKeyChecking=yes"));
        assert!(args.contains(&"-oIdentityAgent=none"));
        assert!(args.ends_with(&["teacher", "100.64.0.2", "voicelink"]));
        assert_eq!(cmd.get_current_dir(), Some(dir));
        assert!(include_str!("../coach.cjs").contains(READY));
    }
}
