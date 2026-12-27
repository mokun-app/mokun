//! Recent workspaces and project lists for the start screen.

use std::path::PathBuf;

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::app_state::{run_blocking, AppState};
use crate::grants::{issue_workspace_grant, SelectedPathGrant};
use crate::{chat_projects, recent_workspaces};

#[tauri::command]
pub(crate) async fn prepare_chat_workspace(app: AppHandle) -> Result<SelectedPathGrant, String> {
    run_blocking(app, |state| {
        let data_root = recent_workspaces::mokun_data_root()?;
        let workspace = recent_workspaces::ensure_chat_workspace(&data_root)?;
        // Record the shared chat workspace so the renderer can persist a durable
        // native lease for it (chat boots resolve without a display path).
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        let recent = recent_workspaces::record(&data_root, &workspace)?;
        let mut grant = issue_workspace_grant(state, workspace, Some(&recent));
        grant.name = "Mokun Chat".to_string();
        Ok(grant)
    })
    .await
}

#[tauri::command]
pub(crate) async fn list_recent_workspaces(
    app: AppHandle,
) -> Result<Vec<recent_workspaces::RecentWorkspace>, String> {
    run_blocking(app, |state| {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        recent_workspaces::list(&recent_workspaces::mokun_data_root()?)
    })
    .await
}

/// Chat and design projects for the start screen, read from the runtime-owned
/// index before any runtime is connected. Read-only; a missing or corrupt
/// index lists as empty.
#[tauri::command]
pub(crate) async fn list_chat_project_recents(
    app: AppHandle,
) -> Result<Vec<chat_projects::ChatProjectRecent>, String> {
    run_blocking(app, |_| {
        Ok(chat_projects::list(&recent_workspaces::mokun_data_root()?))
    })
    .await
}

#[tauri::command]
pub(crate) async fn open_recent_workspace(
    app: AppHandle,
    recent_id: String,
) -> Result<SelectedPathGrant, String> {
    run_blocking(app, move |state| {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        let data_root = recent_workspaces::mokun_data_root()?;
        let entry = recent_workspaces::find(&data_root, &recent_id)?;
        let refreshed =
            recent_workspaces::record(&data_root, PathBuf::from(&entry.display_path).as_path())?;
        Ok(issue_workspace_grant(
            state,
            PathBuf::from(&refreshed.display_path),
            Some(&refreshed),
        ))
    })
    .await
}

#[tauri::command]
pub(crate) fn remove_recent_workspace(
    state: State<'_, AppState>,
    recent_id: String,
) -> Result<(), String> {
    let _guard = state
        .recent_workspaces
        .lock()
        .map_err(|_| "recent workspace store is unavailable".to_owned())?;
    recent_workspaces::remove(&recent_workspaces::mokun_data_root()?, &recent_id)
}

/// Reveal the leased workspace in the OS file manager. The lease is resolved
/// natively; the renderer sends only the opaque id.
#[tauri::command]
pub(crate) fn reveal_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_lease_id: String,
) -> Result<(), String> {
    let _guard = state
        .recent_workspaces
        .lock()
        .map_err(|_| "recent workspace store is unavailable".to_owned())?;
    let entry =
        recent_workspaces::find(&recent_workspaces::mokun_data_root()?, &workspace_lease_id)?;
    app.opener()
        .reveal_item_in_dir(entry.display_path)
        .map_err(|error| error.to_string())
}
