#![cfg_attr(windows, windows_subsystem = "windows")]
#[cfg(any(windows, test))]
mod board;
#[cfg(any(windows, test))]
mod home_coach;
#[cfg(windows)]
mod coach;
#[cfg(windows)]
mod mic;
#[cfg(windows)]
mod phone;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
fn main() {
    windows::run()
}
#[cfg(not(windows))]
fn main() {
    eprintln!("VoiceLink Studio currently targets Windows")
}
