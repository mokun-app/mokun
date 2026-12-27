//! The folders Mokun looks for local models in, changed and shown natively.
//!
//! Threat class `files`: a new folder comes only from a one-shot
//! `ModelsFolder` picker grant. A folder the renderer names has to be one the
//! runtime already lists (`getLocalLibrary`, asked here), and showing it opens
//! that folder itself in the file manager. The file of a listed model is only
//! pointed at there, never opened.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::runtime_connection::{IpcRequest, IpcResponse};
use crate::runtime_successor;
use crate::{consume_grant, AppState, GrantPurpose};

/// What the renderer may name: a folder of the list, or the file of a model in it.
#[derive(Clone, Copy)]
pub enum Listed {
    Folder,
    ModelFile,
}

/// The listed path the renderer named, spelled as the runtime spells it.
pub fn listed_path(answer: &serde_json::Value, kind: Listed, named: &str) -> Option<PathBuf> {
    let (rows, key) = match kind {
        Listed::Folder => ("/library/folders", "path"),
        Listed::ModelFile => ("/library/models", "file"),
    };
    answer
        .pointer(rows)?
        .as_array()?
        .iter()
        .filter_map(|row| row.get(key)?.as_str())
        .find(|path| *path == named && Path::new(path).is_absolute())
        .map(PathBuf::from)
}

async fn ask(
    state: &AppState,
    connection_id: &mut String,
    method: &str,
    params: Option<serde_json::Value>,
) -> Result<IpcResponse, String> {
    let request = IpcRequest {
        id: format!("tauri-models-{}", uuid::Uuid::new_v4()),
        method: method.to_owned(),
        session_id: None,
        params,
    };
    runtime_successor::execute(state, connection_id, request)
        .await
        .map_err(|error| error.to_string())
}

async fn require_listed(
    state: &AppState,
    connection_id: &mut String,
    kind: Listed,
    named: &str,
) -> Result<PathBuf, String> {
    ask(state, connection_id, "getLocalLibrary", None)
        .await?
        .result
        .as_ref()
        .and_then(|answer| listed_path(answer, kind, named))
        .ok_or_else(|| "not one of the local models or their folders".to_owned())
}

async fn use_folder(
    state: &AppState,
    connection_id: &mut String,
    folder: &Path,
    usage: &str,
) -> Result<IpcResponse, String> {
    let params = serde_json::json!({ "path": folder.to_string_lossy(), "use": usage });
    ask(state, connection_id, "useLocalModelFolder", Some(params)).await
}

/// Adds the folder the user just picked, or makes it the place for new models.
#[tauri::command]
pub async fn use_model_folder_from_grant(
    state: State<'_, AppState>,
    mut connection_id: String,
    grant_id: String,
    usage: String,
) -> Result<IpcResponse, String> {
    let folder = consume_grant(&state, &grant_id, GrantPurpose::ModelsFolder, true)?;
    use_folder(&state, &mut connection_id, &folder, &usage).await
}

/// Changes what a listed folder is for, or takes it out of the list.
#[tauri::command]
pub async fn use_listed_model_folder(
    state: State<'_, AppState>,
    mut connection_id: String,
    path: String,
    usage: String,
) -> Result<IpcResponse, String> {
    let folder = require_listed(&state, &mut connection_id, Listed::Folder, &path).await?;
    use_folder(&state, &mut connection_id, &folder, &usage).await
}

/// Shows a listed folder in the file manager.
#[tauri::command]
pub async fn open_model_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    mut connection_id: String,
    path: String,
) -> Result<(), String> {
    let folder = require_listed(&state, &mut connection_id, Listed::Folder, &path).await?;
    if !folder.is_dir() {
        return Err("the folder is not there".to_owned());
    }
    app.opener()
        .open_path(folder.to_string_lossy(), None::<&str>)
        .map_err(|error| error.to_string())
}

/// Shows the file of a listed model in the file manager.
#[tauri::command]
pub async fn show_model_file(
    app: AppHandle,
    state: State<'_, AppState>,
    mut connection_id: String,
    file: String,
) -> Result<(), String> {
    let file = require_listed(&state, &mut connection_id, Listed::ModelFile, &file).await?;
    app.opener()
        .reveal_item_in_dir(file)
        .map_err(|error| error.to_string())
}
