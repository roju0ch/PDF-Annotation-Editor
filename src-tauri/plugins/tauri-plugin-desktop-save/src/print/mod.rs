#[cfg(not(target_os = "windows"))]
use super::CommandError;
use serde::Serialize;

#[cfg(target_os = "windows")]
mod editor;
#[cfg(target_os = "windows")]
pub(super) use editor::guard_editor;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod win32;

#[cfg(target_os = "linux")]
pub(super) use linux::show;
#[cfg(target_os = "macos")]
pub(super) use macos::show;
#[cfg(target_os = "windows")]
pub(super) use win32::show;

#[derive(Serialize)]
pub(super) struct PrintResult {
    status: &'static str,
}

#[cfg(not(target_os = "windows"))]
fn unavailable() -> CommandError {
    CommandError {
        code: "print-unavailable",
        message: "Der Systemdruckdialog konnte die PDF nicht öffnen.",
    }
}
