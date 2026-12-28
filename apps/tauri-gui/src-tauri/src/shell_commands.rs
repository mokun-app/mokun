//! What the shell offers the webview about itself: capabilities and external links.

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

use crate::{app_update, desktop};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientCapabilities {
    pub platform: String,
    pub chat_streaming: bool,
    pub sessions_projects: bool,
    pub inspector_canvas: bool,
    pub workspace_editor: bool,
    pub mcp_skills_memory_settings: bool,
    pub read_aloud: bool,
    pub file_dialogs: bool,
    pub sidecar_runtime: bool,
    pub auto_update: bool,
    /// This build pins the sandbox floor (TSEC-3 non-downgradable require).
    pub os_shell_sandbox_required: bool,
    /// User home directory for `~` path abbreviation in the UI (Swift friendlyPath).
    pub home_dir: String,
    /// The main window shows a Mica backdrop the shell's ground lets through.
    pub translucent_ground: bool,
    /// Typing `mokun` in a terminal opens this product's terminal client.
    pub terminal_command: bool,
}

/// Platform identity for the capability plane.
fn platform_id() -> String {
    match std::env::consts::OS {
        "macos" => "macos",
        "windows" => "windows",
        other => other,
    }
    .to_owned()
}

/// Schemes the OS opener may be handed: web links and `mailto:` (the email
/// draft card's "Open in Mail"). No filesystem or custom-scheme opens.
pub(crate) fn external_scheme_allowed(scheme: &str) -> bool {
    matches!(
        scheme.to_ascii_lowercase().as_str(),
        "http" | "https" | "mailto"
    )
}

/// Open an external URL (citations, docs links, mail drafts) through the OS
/// opener. The URL is validated to a safe scheme.
#[tauri::command]
pub(crate) fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|_| "invalid url".to_owned())?;
    if !external_scheme_allowed(parsed.scheme()) {
        return Err("only http(s) and mailto urls can be opened".to_owned());
    }
    app.opener()
        .open_url(parsed.to_string(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn get_desktop_capabilities() -> ClientCapabilities {
    let apple = platform_id() == "macos";
    let home_dir = dirs::home_dir()
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_default();
    ClientCapabilities {
        platform: platform_id(),
        chat_streaming: true,
        sessions_projects: true,
        inspector_canvas: true,
        workspace_editor: true,
        mcp_skills_memory_settings: true,
        read_aloud: apple,
        file_dialogs: true,
        sidecar_runtime: true,
        auto_update: app_update::supported(),
        // Measured, not inferred: this build pins the sandbox floor in the
        // sidecar spawn (TSEC-3 non-downgradable require).
        os_shell_sandbox_required: true,
        home_dir,
        translucent_ground: desktop::translucent_ground(),
        terminal_command: terminal_command_installed(),
    }
}

/// The package installs the command on Linux; on Windows the runtime writes it at each start and
/// leaves another program's file of that name alone, so the file has to carry its marker.
fn terminal_command_installed() -> bool {
    match std::env::consts::OS {
        "linux" => std::path::Path::new("/usr/bin/mokun").is_file(),
        "windows" => dirs::data_local_dir()
            .map(|dir| dir.join("Microsoft").join("WindowsApps").join("mokun.cmd"))
            .and_then(|file| std::fs::read_to_string(file).ok())
            .is_some_and(|script| script.contains("mokun-terminal-command")),
        _ => false,
    }
}
