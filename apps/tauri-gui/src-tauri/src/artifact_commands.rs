//! Artifact preview resources and browser pane frames.

use tauri::State;

use crate::app_state::AppState;
use crate::artifact_preview::{self, PreviewHandle};

/// The browser pane's next frame as raw bytes (`ipc::Response` reaches the
/// webview as an `ArrayBuffer`, not a JSON number array).
#[tauri::command]
pub(crate) async fn read_browser_pane_frame(
    state: State<'_, AppState>,
    connection_id: String,
    session_id: String,
    after_seq: u64,
    wait_ms: u64,
) -> Result<tauri::ipc::Response, String> {
    state
        .connections
        .fetch_browser_pane_frame(&connection_id, &session_id, after_seq, wait_ms)
        .await
        .map(tauri::ipc::Response::new)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn prepare_artifact_preview(
    state: State<'_, AppState>,
    connection_id: String,
    session_id: String,
    relative_path: String,
) -> Result<PreviewHandle, String> {
    artifact_preview::validate_ref(&relative_path).map_err(|error| error.to_string())?;
    let (mime_type, bytes) = state
        .connections
        .fetch_artifact(
            &connection_id,
            &session_id,
            &relative_path,
            None,
            &artifact_preview::ExportOptions::default(),
        )
        .await
        .map_err(|error| error.to_string())?;
    state
        .previews
        .register(&session_id, &relative_path, &mime_type, bytes)
        .map_err(|error| error.to_string())
}

/// The prepared artifact's bytes (`ipc::Response` reaches the webview as an
/// `ArrayBuffer`); its mime type and kind are the `PreviewHandle`'s.
#[tauri::command]
pub(crate) async fn read_artifact_preview(
    state: State<'_, AppState>,
    preview_id: String,
) -> Result<tauri::ipc::Response, String> {
    let bytes = state
        .previews
        .bytes(&preview_id)
        .ok_or_else(|| artifact_preview::PreviewError::NotFound.to_string())?;
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

#[tauri::command]
pub(crate) fn close_artifact_preview(
    state: State<'_, AppState>,
    preview_id: String,
) -> Result<(), String> {
    state.previews.close(&preview_id);
    Ok(())
}
