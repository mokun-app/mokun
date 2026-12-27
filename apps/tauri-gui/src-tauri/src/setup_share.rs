//! "Share my setup" bundles (`.mokun-setup`) through native dialogs.
//!
//! Threat class `files`: the export destination is user-authored in the save
//! dialog; the import file comes from a one-shot `Open` picker grant. The
//! renderer never learns either path. A preview consumes the picker grant and
//! hands back a fresh one-shot grant for the same file, which only the import
//! consumes — so preview and import read the file the user picked once.
//! Secret findings, the bundle format and the install all stay in the runtime
//! (`backup/setup-bundle-*.ts`).

use std::path::PathBuf;
use std::time::Instant;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::runtime_connection::{IpcRequest, IpcResponse};
use crate::runtime_successor;
use crate::{consume_grant, AppState, GrantPurpose, PathGrant};

async fn run_setup_action(
    state: &AppState,
    connection_id: &str,
    method: &str,
    params: serde_json::Value,
) -> Result<IpcResponse, String> {
    runtime_successor::execute(
        state,
        &mut connection_id.to_owned(),
        IpcRequest {
            id: format!("tauri-setup-{}", uuid::Uuid::new_v4()),
            method: method.to_owned(),
            session_id: None,
            params: Some(params),
        },
    )
    .await
    .map_err(|error| error.to_string())
}

/// Export after the renderer resolved every secret finding (`exportSetupBundle`
/// without a destination is the check; this call writes).
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn export_setup_bundle_to_save_dialog(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    selection: serde_json::Value,
    decisions: Option<serde_json::Value>,
    default_filename: Option<String>,
    title: Option<String>,
    filter_name: Option<String>,
) -> Result<IpcResponse, String> {
    if !selection.is_object() {
        return Err("selection must be an object".to_owned());
    }
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let default_name = default_filename
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "my-mokun-setup.mokun-setup".to_owned());
    app.dialog()
        .file()
        .set_title(title.as_deref().unwrap_or_default())
        .set_file_name(&default_name)
        .add_filter(
            filter_name.as_deref().unwrap_or("Mokun setup"),
            &["mokun-setup"],
        )
        .save_file(move |path| {
            let _ = tx.send(path.and_then(|file| file.into_path().ok()));
        });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        return Ok(IpcResponse {
            id: "tauri-setup-export-cancelled".to_owned(),
            result: Some(serde_json::json!({ "success": false, "cancelled": true })),
            error: None,
        });
    };
    let mut params = serde_json::json!({
        "destinationPath": path.to_string_lossy(),
        "selection": selection,
    });
    if let Some(decisions) = decisions.filter(serde_json::Value::is_object) {
        params["decisions"] = decisions;
    }
    run_setup_action(&state, &connection_id, "exportSetupBundle", params).await
}

/// Preview a picked `.mokun-setup`; the result carries `importGrantId` for the import.
#[tauri::command]
pub async fn preview_setup_bundle_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    let mut response = run_setup_action(
        &state,
        &connection_id,
        "previewSetupBundle",
        serde_json::json!({ "archivePath": path.to_string_lossy() }),
    )
    .await?;
    let previewed = response
        .result
        .as_ref()
        .and_then(|result| result.get("success"))
        .and_then(serde_json::Value::as_bool)
        == Some(true);
    if let (true, Some(result)) = (previewed, response.result.as_mut()) {
        let import_grant = uuid::Uuid::new_v4().to_string();
        state.grants.lock().expect("grants lock").insert(
            import_grant.clone(),
            PathGrant {
                path,
                purpose: GrantPurpose::Open,
                directory: false,
                created_at: Instant::now(),
            },
        );
        result["importGrantId"] = serde_json::Value::String(import_grant);
    }
    Ok(response)
}

/// Import the previewed file; the runtime refuses it when the digest moved.
#[tauri::command]
pub async fn import_setup_bundle_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    expected_digest: String,
    skip: Option<Vec<String>>,
    replace: Option<Vec<String>>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    run_setup_action(
        &state,
        &connection_id,
        "importSetupBundle",
        serde_json::json!({
            "archivePath": path.to_string_lossy(),
            "expectedDigest": expected_digest,
            "skip": skip.unwrap_or_default(),
            "replace": replace.unwrap_or_default(),
        }),
    )
    .await
}
