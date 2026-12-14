//! Help › Export Diagnostics: the runtime builds the allowlisted bundle
//! (`ipc/diagnostics-route.ts`), the user picks where it is saved in the
//! native dialog, and the file manager shows it. The renderer never learns or
//! chooses the destination.

use std::path::PathBuf;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::AppState;

/// The saved bundle's path, or `None` when the dialog was cancelled.
#[tauri::command]
pub async fn save_diagnostics_export(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    // The bundle is app-wide, so any live runtime builds the same one.
    let connection_id = state
        .connections
        .connection_ids()
        .await
        .into_iter()
        .next()
        .ok_or_else(|| "no runtime is connected".to_owned())?;
    let (file_name, body) = state
        .connections
        .fetch_diagnostics_zip(&connection_id)
        .await
        .map_err(|error| error.to_string())?;

    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    app.dialog()
        .file()
        .set_file_name(&file_name)
        .add_filter("Zip", &["zip"])
        .save_file(move |selected| {
            let _ = tx.send(selected.and_then(|file| file.into_path().ok()));
        });
    let Some(destination) = rx
        .await
        .map_err(|_| "save dialog unavailable".to_owned())?
    else {
        return Ok(None);
    };

    let written = destination.clone();
    tauri::async_runtime::spawn_blocking(move || std::fs::write(&written, body))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
        .map_err(|error| format!("could not save the file: {error}"))?;
    let _ = app.opener().reveal_item_in_dir(&destination);
    Ok(Some(destination.to_string_lossy().into_owned()))
}
