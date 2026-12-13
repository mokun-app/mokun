//! "Start at login" (default off). Windows uses `tauri-plugin-autostart` (the
//! registry Run key); Linux writes its own XDG autostart entry, so it describes
//! Mokun and names the launcher that survives a restart (an AppImage's own file,
//! not its temporary mount); under Flatpak the XDG Background portal's autostart
//! flag is the only path that works, and the choice is remembered in a marker
//! file because the portal has no read-back. Autostarted launches carry
//! [`BACKGROUND_ARG`].

use std::path::PathBuf;

use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

pub const BACKGROUND_ARG: &str = "--background";
const PORTAL_MARKER: &str = "autostart-portal";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutostartBackend {
    Plugin,
    Portal,
    XdgEntry,
}

pub fn backend(linux: bool, flatpak: bool) -> AutostartBackend {
    match (linux, flatpak) {
        (true, true) => AutostartBackend::Portal,
        (true, false) => AutostartBackend::XdgEntry,
        _ => AutostartBackend::Plugin,
    }
}

fn current_backend() -> AutostartBackend {
    #[cfg(target_os = "linux")]
    return backend(true, super::linux::in_flatpak());
    #[cfg(not(target_os = "linux"))]
    backend(false, false)
}

/// The file name the plugin used too, so an entry written before stays recognized and removable.
const XDG_ENTRY_FILE: &str = "Mokun.desktop";

fn xdg_entry_path() -> Result<PathBuf, String> {
    dirs::config_dir()
        .map(|dir| dir.join("autostart").join(XDG_ENTRY_FILE))
        .ok_or_else(|| "the config directory is unavailable".to_owned())
}

/// The autostart entry for `launcher`: a desktop entry quotes the program path (spec §Exec).
pub fn xdg_entry_text(launcher: &str) -> String {
    let quoted = launcher.replace('\\', "\\\\").replace('"', "\\\"");
    format!(
        "[Desktop Entry]\nType=Application\nVersion=1.0\nName=Mokun\n\
         Comment=Starts Mokun in the background for scheduled automations\n\
         Exec=\"{quoted}\" {BACKGROUND_ARG}\nIcon=mokun-tauri\nStartupNotify=false\n\
         Terminal=false\nX-GNOME-Autostart-enabled=true\n"
    )
}

/// What to start at login: an AppImage's own file (`APPIMAGE`), else this executable.
fn launcher_path() -> Result<String, String> {
    if let Some(appimage) = std::env::var_os("APPIMAGE").filter(|value| !value.is_empty()) {
        return Ok(appimage.to_string_lossy().into_owned());
    }
    std::env::current_exe()
        .map(|exe| exe.to_string_lossy().into_owned())
        .map_err(|error| error.to_string())
}

fn set_xdg_entry(enabled: bool) -> Result<(), String> {
    let path = xdg_entry_path()?;
    if enabled {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&path, xdg_entry_text(&launcher_path()?)).map_err(|error| error.to_string())
    } else {
        match std::fs::remove_file(&path) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        }
    }
}

fn marker_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join(PORTAL_MARKER))
        .map_err(|error| error.to_string())
}

pub fn is_enabled(app: &AppHandle) -> bool {
    match current_backend() {
        AutostartBackend::Plugin => app.autolaunch().is_enabled().unwrap_or(false),
        AutostartBackend::Portal => marker_path(app).map(|path| path.exists()).unwrap_or(false),
        AutostartBackend::XdgEntry => xdg_entry_path().map(|path| path.exists()).unwrap_or(false),
    }
}

pub fn set_enabled(app: &AppHandle, enabled: bool, reason: &str) -> Result<bool, String> {
    match current_backend() {
        AutostartBackend::Plugin => {
            let manager = app.autolaunch();
            if enabled {
                manager.enable().map_err(|error| error.to_string())?;
            } else {
                manager.disable().map_err(|error| error.to_string())?;
            }
        }
        AutostartBackend::Portal => set_portal(app, enabled, reason)?,
        AutostartBackend::XdgEntry => set_xdg_entry(enabled)?,
    }
    Ok(is_enabled(app))
}

#[cfg(target_os = "linux")]
fn set_portal(app: &AppHandle, enabled: bool, reason: &str) -> Result<(), String> {
    let commandline = if enabled {
        let exe = std::env::current_exe().map_err(|error| error.to_string())?;
        Some(super::policy::portal_commandline(&exe.to_string_lossy()))
    } else {
        None
    };
    let answer = super::linux::SessionBus::connect()?.request_background(
        reason,
        Some(enabled),
        commandline,
    )?;
    // The marker is the read-back the portal lacks: it says "on" only when the portal did.
    let marker = marker_path(app)?;
    if enabled && answer.autostart {
        if let Some(parent) = marker.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&marker, b"1").map_err(|error| error.to_string())
    } else {
        match std::fs::remove_file(&marker) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn set_portal(_app: &AppHandle, _enabled: bool, _reason: &str) -> Result<(), String> {
    Err("the Background portal exists on Linux only".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linux_writes_its_own_entry_and_flatpak_asks_the_portal() {
        assert_eq!(backend(true, false), AutostartBackend::XdgEntry);
        assert_eq!(backend(true, true), AutostartBackend::Portal);
        assert_eq!(backend(false, false), AutostartBackend::Plugin);
    }

    #[test]
    fn the_entry_describes_mokun_and_quotes_the_launcher() {
        let text = xdg_entry_text("/home/alice/Apps/Mokun \"beta\".AppImage");
        assert!(text.contains("Comment=Starts Mokun in the background for scheduled automations\n"));
        assert!(
            text.contains("Exec=\"/home/alice/Apps/Mokun \\\"beta\\\".AppImage\" --background\n")
        );
        assert!(text.contains("Icon=mokun-tauri\n"));
        assert!(!text.contains("startup script"));
    }
}
