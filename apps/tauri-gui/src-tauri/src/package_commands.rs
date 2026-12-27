//! Skill packages and Mokun backups moved through native dialogs and grants.

use std::path::PathBuf;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::app_state::AppState;
use crate::grants::{consume_grant, GrantPurpose};
use crate::project_addressing;
use crate::runtime_actions::resolve_project_root;
use crate::runtime_connection::IpcRequest;

/// Install a skill package (.skill / .zip / SKILL.md / folder) from a
/// one-shot file-picker grant. The renderer never learns the path; the
/// resolved path is forwarded to the canonical runtime `installSkill` IPC.
#[tauri::command]
pub(crate) async fn install_skill_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    scope: Option<String>,
    project_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    let scope_value = scope.as_deref().filter(|value| *value == "project");
    let mut params = serde_json::json!({ "path": path.to_string_lossy() });
    if scope_value.is_some() {
        params["scope"] = serde_json::Value::String("project".to_owned());
    }
    let mut request = IpcRequest {
        id: format!("tauri-skill-{}", uuid::Uuid::new_v4()),
        method: "installSkill".to_owned(),
        session_id: None,
        params: Some(params),
    };
    if let Some(project_id) = project_id {
        let root = resolve_project_root(&state, &connection_id, &project_id).await?;
        project_addressing::address_request(&mut request, &root)?;
    }
    let response = state
        .connections
        .execute(&connection_id, request)
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}

/// Export an installed skill as a `.skill` package to a user-picked
/// destination (Swift `SkillDetailView.exportSkill`). The destination is
/// authored in the native save dialog; the zip bytes are written by the
/// runtime's canonical `exportSkill` IPC, not this shell.
#[tauri::command]
pub(crate) async fn export_skill_to_save_dialog(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    skill_id: String,
    title: Option<String>,
    filter_name: Option<String>,
    project_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let default_name = format!("{skill_id}.skill");
    let builder = app
        .dialog()
        .file()
        .set_title(title.as_deref().unwrap_or_default())
        .set_file_name(&default_name)
        .add_filter(
            filter_name.as_deref().unwrap_or("Skill package"),
            &["skill"],
        );
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        // User cancelled — no export, no error.
        return Ok(serde_json::json!({ "success": false, "cancelled": true }));
    };
    let mut request = IpcRequest {
        id: format!("tauri-skill-export-{}", uuid::Uuid::new_v4()),
        method: "exportSkill".to_owned(),
        session_id: None,
        params: Some(serde_json::json!({
            "id": skill_id,
            "destinationPath": path.to_string_lossy(),
        })),
    };
    if let Some(project_id) = project_id {
        let root = resolve_project_root(&state, &connection_id, &project_id).await?;
        project_addressing::address_request(&mut request, &root)?;
    }
    let response = state
        .connections
        .execute(&connection_id, request)
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}

/// Export a zip of the Mokun data folder (Swift Backup `localBackupSection`).
/// Destination is user-authored in the native save dialog; bytes are written
/// by the canonical `exportMokunBackup` IPC.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub(crate) async fn export_mokun_backup_to_save_dialog(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    default_filename: Option<String>,
    include_logs: Option<bool>,
    include_traces: Option<bool>,
    include_lsp: Option<bool>,
    password: Option<String>,
    title: Option<String>,
    filter_name: Option<String>,
) -> Result<serde_json::Value, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let default_name = default_filename
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "mokun-backup.zip".to_owned());
    let builder = app
        .dialog()
        .file()
        .set_title(title.as_deref().unwrap_or_default())
        .set_file_name(&default_name)
        .add_filter(filter_name.as_deref().unwrap_or("Mokun backup"), &["zip"]);
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        return Ok(serde_json::json!({ "success": false, "cancelled": true }));
    };
    let mut params = serde_json::json!({
        "destinationPath": path.to_string_lossy(),
    });
    if include_logs == Some(true) {
        params["includeLogs"] = serde_json::Value::Bool(true);
    }
    if include_traces == Some(true) {
        params["includeTraces"] = serde_json::Value::Bool(true);
    }
    if include_lsp == Some(true) {
        params["includeLsp"] = serde_json::Value::Bool(true);
    }
    if let Some(password) = password.filter(|value| !value.is_empty()) {
        params["password"] = serde_json::Value::String(password);
    }
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-backup-export-{}", uuid::Uuid::new_v4()),
                method: "exportMokunBackup".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}

/// Import a Mokun backup zip from a one-shot file-picker grant. The renderer
/// never learns the path; Rust forwards it to `importMokunBackup`.
#[tauri::command]
pub(crate) async fn import_mokun_backup_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    mode: Option<String>,
    password: Option<String>,
) -> Result<serde_json::Value, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    let mode_value = match mode.as_deref() {
        Some("replace") => "replace",
        _ => "merge",
    };
    let mut params = serde_json::json!({
        "archivePath": path.to_string_lossy(),
        "mode": mode_value,
    });
    if let Some(password) = password.filter(|value| !value.is_empty()) {
        params["password"] = serde_json::Value::String(password);
    }
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-backup-import-{}", uuid::Uuid::new_v4()),
                method: "importMokunBackup".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}
