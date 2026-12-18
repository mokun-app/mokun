//! "Bring what other assistants know": the export files of another assistant
//! (a `.zip` / `.json`, or a folder such as LM Studio's) through native pickers.
//!
//! Threat class `files`: `previewImport.paths` is a renderer path key
//! (`renderer_paths.rs`), so the generic transport refuses it. The picked paths
//! are chosen in the OS dialog here, forwarded here and kept on this side so
//! "Add another file" previews every file granted so far without the renderer
//! ever naming or learning a path; a drop on the window is remembered here the
//! same way. The paste path carries no path and goes through the generic transport. Reading, sorting and committing stay in the
//! runtime (`import/`).

use std::path::{Path, PathBuf};

use serde::Deserialize;
use tauri::{AppHandle, DragDropEvent, Manager, Runtime, State, Window, WindowEvent};
use tauri_plugin_dialog::DialogExt;

use crate::runtime_connection::{IpcRequest, IpcResponse};
use crate::AppState;

/// Bound on the files one import may name (several zips of one export merge).
pub const MAX_IMPORT_PATHS: usize = 32;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ImportPickKind {
    Files,
    Folder,
}

/// The paths to preview: what the user picked now, after the ones granted
/// before when they add to them. Duplicates drop, the bound holds.
pub fn merge_import_paths(previous: &[PathBuf], picked: Vec<PathBuf>, add: bool) -> Vec<PathBuf> {
    let mut merged: Vec<PathBuf> = if add { previous.to_vec() } else { Vec::new() };
    for path in picked {
        if merged.len() >= MAX_IMPORT_PATHS {
            break;
        }
        if !merged.contains(&path) {
            merged.push(path);
        }
    }
    merged
}

async fn pick_paths(
    app: &AppHandle,
    kind: ImportPickKind,
    title: Option<String>,
    filter_name: Option<String>,
) -> Result<Vec<PathBuf>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Vec<PathBuf>>();
    let builder = app
        .dialog()
        .file()
        .set_title(title.as_deref().unwrap_or_default());
    match kind {
        ImportPickKind::Files => builder
            .add_filter(filter_name.as_deref().unwrap_or("Export"), &["zip", "json"])
            .pick_files(move |picked| {
                let paths = picked
                    .unwrap_or_default()
                    .into_iter()
                    .filter_map(|file| file.into_path().ok())
                    .collect();
                let _ = tx.send(paths);
            }),
        ImportPickKind::Folder => builder.pick_folder(move |picked| {
            let _ = tx.send(
                picked
                    .and_then(|folder| folder.into_path().ok())
                    .into_iter()
                    .collect(),
            );
        }),
    }
    rx.await.map_err(|_| "file picker unavailable".to_owned())
}

/// The answer when nothing was picked or dropped that the flow can read.
fn nothing_to_read(id: &str, unsupported: bool) -> IpcResponse {
    IpcResponse {
        id: id.to_owned(),
        result: Some(serde_json::json!({
            "success": false,
            "cancelled": true,
            "unsupported": unsupported
        })),
        error: None,
    }
}

/// `previewImport {paths, sort}` on the runtime for `picked`, after the paths granted
/// earlier when `add`; the merged set is kept when the runtime could read it.
async fn preview_paths(
    state: &AppState,
    connection_id: &str,
    picked: Vec<PathBuf>,
    add: bool,
    sort: bool,
) -> Result<IpcResponse, String> {
    let previous = state
        .import_paths
        .lock()
        .expect("import paths lock")
        .clone();
    let paths = merge_import_paths(&previous, picked, add);
    let response = state
        .connections
        .execute(
            connection_id,
            IpcRequest {
                id: format!("tauri-import-{}", uuid::Uuid::new_v4()),
                method: "previewImport".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({
                    "paths": paths.iter().map(|path| path.to_string_lossy()).collect::<Vec<_>>(),
                    "sort": sort,
                })),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    let read = response
        .result
        .as_ref()
        .and_then(|result| result.get("success"))
        .and_then(serde_json::Value::as_bool)
        == Some(true);
    if read {
        *state.import_paths.lock().expect("import paths lock") = paths;
    }
    Ok(response)
}

/// Pick export files or a folder, then `previewImport {paths, sort}` on the
/// runtime. `add` keeps the paths granted earlier in this flow.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn preview_import_from_picker(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    kind: ImportPickKind,
    add: bool,
    sort: bool,
    title: Option<String>,
    filter_name: Option<String>,
) -> Result<IpcResponse, String> {
    let picked = pick_paths(&app, kind, title, filter_name).await?;
    if picked.is_empty() {
        return Ok(nothing_to_read("tauri-import-cancelled", false));
    }
    preview_paths(&state, &connection_id, picked, add, sort).await
}

/// Whether a dropped path is something an import can read: a folder, or a `.zip` / `.json` file.
pub fn is_importable_drop(path: &Path, is_dir: bool) -> bool {
    is_dir
        || path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| {
                extension.eq_ignore_ascii_case("zip") || extension.eq_ignore_ascii_case("json")
            })
}

/// Remembers what the user dropped on the main window, for the import drop zone to read.
pub fn handle_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
        let state = window.state::<AppState>();
        *state.import_drop.lock().expect("import drop lock") = paths.clone();
    }
}

/// Preview what was last dropped on the window, as the picker's result would be: the same
/// paths-on-this-side rule, the same `add` and merge. The drop is consumed.
#[tauri::command]
pub async fn preview_import_from_drop(
    state: State<'_, AppState>,
    connection_id: String,
    add: bool,
    sort: bool,
) -> Result<IpcResponse, String> {
    let dropped = std::mem::take(&mut *state.import_drop.lock().expect("import drop lock"));
    let picked: Vec<PathBuf> = dropped
        .into_iter()
        .filter(|path| is_importable_drop(path, path.is_dir()))
        .collect();
    if picked.is_empty() {
        return Ok(nothing_to_read("tauri-import-unsupported", true));
    }
    preview_paths(&state, &connection_id, picked, add, sort).await
}

/// Forget the paths granted for the import flow that just ended.
#[tauri::command]
pub fn forget_import_paths(state: State<'_, AppState>) {
    state
        .import_paths
        .lock()
        .expect("import paths lock")
        .clear();
}
