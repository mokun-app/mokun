//! Browser pane uploads: a page's file chooser (`browserPane.prompt` of kind
//! `file`) is answered with files the user picks in the native dialog.
//!
//! Threat class `files`: the picker and the forward to the runtime's
//! `browserPanePrompt` both run here, so the renderer never names a path —
//! the generic transport refuses a `browserPanePrompt` that carries `files`
//! (`renderer_paths`). Validation of the answer stays in the
//! runtime's prompt plane.

use std::path::PathBuf;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::runtime_connection::{IpcRequest, IpcResponse};
use crate::AppState;

/// The runtime answer for what the user picked: no file = Cancel.
pub fn file_prompt_answer(prompt_id: &str, paths: &[PathBuf]) -> serde_json::Value {
    let files: Vec<String> = paths
        .iter()
        .filter(|path| path.is_file())
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    if files.is_empty() {
        serde_json::json!({ "id": prompt_id, "accept": false })
    } else {
        serde_json::json!({ "id": prompt_id, "accept": true, "files": files })
    }
}

/// Native picker for a page's file chooser, then `browserPanePrompt` under
/// `session_id` (the chat the renderer displays).
#[tauri::command]
pub async fn answer_browser_file_prompt(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    session_id: Option<String>,
    prompt_id: String,
    multiple: bool,
    title: Option<String>,
) -> Result<IpcResponse, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Vec<PathBuf>>();
    let fallback = if multiple {
        "Choose files to upload"
    } else {
        "Choose a file to upload"
    };
    let dialog = app
        .dialog()
        .file()
        .set_title(title.as_deref().unwrap_or(fallback));
    if multiple {
        dialog.pick_files(move |picked| {
            let paths = picked
                .unwrap_or_default()
                .into_iter()
                .filter_map(|file| file.into_path().ok())
                .collect();
            let _ = tx.send(paths);
        });
    } else {
        dialog.pick_file(move |picked| {
            let paths = picked
                .and_then(|file| file.into_path().ok())
                .into_iter()
                .collect();
            let _ = tx.send(paths);
        });
    }
    let paths = rx.await.map_err(|_| "file picker unavailable".to_owned())?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-upload-{}", uuid::Uuid::new_v4()),
                method: "browserPanePrompt".to_owned(),
                session_id,
                params: Some(file_prompt_answer(&prompt_id, &paths)),
            },
        )
        .await
        .map_err(|error| error.to_string())
}
