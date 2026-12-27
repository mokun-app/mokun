//! One-shot path grants: the native picker issues them, commands consume them.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::app_state::AppState;
use crate::recent_workspaces;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectedPathGrant {
    pub grant_id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recent_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_path: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum GrantPurpose {
    Open,
    Workspace,
    ProjectDocument,
    ProjectReadOnlyPath,
    /// Design tab: a design system to import (folder, `.zip` or Markdown file),
    /// consumed by `import_design_system_from_grant`.
    DesignSystem,
    WorkingFolder,
    /// Design system setup source: a folder (directory grant), a Figma `.fig`,
    /// a PowerPoint template or an asset file (file grants), consumed together by
    /// `prepare_design_system_setup_from_grants`.
    DesignSource,
    /// Chat composer attachment (picker or OS drop), consumed by
    /// `chat_attachments::attach_chat_file_from_grant`.
    ChatAttachment,
    /// Settings › chat folder: only the display path is used (the folder is a plain
    /// setting the runtime reads), so nothing consumes this grant.
    ChatFolder,
    /// Settings › Providers › Mokun: a folder with local models, consumed by
    /// `model_folders::use_model_folder_from_grant`.
    ModelsFolder,
    /// Settings › Providers › Mokun: the user's own `llama-server`, a plain setting like `ChatFolder`.
    EngineFile,
}

#[derive(Debug)]
pub(crate) struct PathGrant {
    pub(crate) path: PathBuf,
    pub(crate) purpose: GrantPurpose,
    pub(crate) directory: bool,
    pub(crate) created_at: Instant,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePickerOptions {
    pub title: Option<String>,
    pub extensions: Option<Vec<String>>,
    /// Select a directory (workspace root) instead of a file.
    pub directory: Option<bool>,
    pub purpose: Option<GrantPurpose>,
}

pub(crate) const GRANT_TTL: Duration = Duration::from_secs(5 * 60);
/// A design-system setup form is filled slowly (company blurb, repos, files):
/// its picks stay valid until Continue, bounded at half an hour.
const DESIGN_SOURCE_GRANT_TTL: Duration = Duration::from_secs(30 * 60);

/// How long a picker grant stays consumable (and is kept by pruning).
pub(crate) fn grant_ttl(purpose: GrantPurpose) -> Duration {
    match purpose {
        GrantPurpose::DesignSource => DESIGN_SOURCE_GRANT_TTL,
        _ => GRANT_TTL,
    }
}

/// Remove a one-shot grant and check it is valid for `purpose`. The returned
/// grant can be put back with [`restore_grant`] if the work it authorized
/// failed before doing anything.
pub(crate) fn take_grant(
    state: &AppState,
    grant_id: &str,
    purpose: GrantPurpose,
    directory: bool,
) -> Result<PathGrant, String> {
    let grant = state
        .grants
        .lock()
        .expect("grants lock")
        .remove(grant_id)
        .ok_or_else(|| "unknown, expired, or already consumed path grant".to_owned())?;
    if grant.created_at.elapsed() > grant_ttl(grant.purpose)
        || grant.purpose != purpose
        || grant.directory != directory
    {
        return Err("path grant is expired or not valid for this operation".to_owned());
    }
    Ok(grant)
}

pub(crate) fn restore_grant(state: &AppState, grant_id: &str, grant: PathGrant) {
    state
        .grants
        .lock()
        .expect("grants lock")
        .insert(grant_id.to_owned(), grant);
}

pub(crate) fn consume_grant(
    state: &AppState,
    grant_id: &str,
    purpose: GrantPurpose,
    directory: bool,
) -> Result<PathBuf, String> {
    let grant = take_grant(state, grant_id, purpose, directory)?;
    recent_workspaces::canonical_path(&grant.path)
        .map_err(|error| format!("selected path is unavailable: {error}"))
}

pub(crate) fn issue_workspace_grant(
    state: &AppState,
    path: PathBuf,
    recent: Option<&recent_workspaces::RecentWorkspace>,
) -> SelectedPathGrant {
    let grant_id = uuid::Uuid::new_v4().to_string();
    let name = recent.map(|entry| entry.name.clone()).unwrap_or_else(|| {
        path.file_name()
            .map(|value| value.to_string_lossy().into_owned())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| path.to_string_lossy().into_owned())
    });
    state.grants.lock().expect("grants lock").insert(
        grant_id.clone(),
        PathGrant {
            path: path.clone(),
            purpose: GrantPurpose::Workspace,
            directory: true,
            created_at: Instant::now(),
        },
    );
    SelectedPathGrant {
        grant_id,
        name,
        recent_id: recent.map(|entry| entry.id.clone()),
        display_path: Some(path.to_string_lossy().into_owned()),
    }
}

/// Native file picker. Returns an opaque grant id; the frontend never receives
/// a path it can hand to an unrelated command.
#[tauri::command]
pub(crate) async fn show_file_picker(
    app: AppHandle,
    state: State<'_, AppState>,
    options: Option<FilePickerOptions>,
) -> Result<Option<SelectedPathGrant>, String> {
    let options = options.unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(title) = options.title.as_deref() {
        builder = builder.set_title(title);
    }
    if let Some(extensions) = options
        .extensions
        .as_ref()
        .filter(|items| !items.is_empty())
    {
        let refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter("Supported files", &refs);
    }
    if options.directory.unwrap_or(false) {
        builder.pick_folder(move |path| {
            let resolved = path.and_then(|file| file.into_path().ok());
            let _ = tx.send(resolved);
        });
    } else {
        builder.pick_file(move |path| {
            let resolved = path.and_then(|file| file.into_path().ok());
            let _ = tx.send(resolved);
        });
    }
    let selected = rx.await.map_err(|_| "file picker unavailable".to_owned())?;
    let Some(path) = selected else {
        return Ok(None);
    };
    let grant_id = uuid::Uuid::new_v4().to_string();
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let purpose = options.purpose.unwrap_or(GrantPurpose::Open);
    let recent = if purpose == GrantPurpose::Workspace && options.directory.unwrap_or(false) {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        let data_root = recent_workspaces::mokun_data_root()?;
        Some(recent_workspaces::record(&data_root, &path)?)
    } else {
        None
    };
    state.grants.lock().expect("grants lock").insert(
        grant_id.clone(),
        PathGrant {
            path: path.clone(),
            purpose,
            directory: options.directory.unwrap_or(false),
            created_at: Instant::now(),
        },
    );
    Ok(Some(SelectedPathGrant {
        grant_id,
        name,
        recent_id: recent.as_ref().map(|entry| entry.id.clone()),
        display_path: recent.map(|entry| entry.display_path).or_else(|| {
            // Working-folder picks need a display path so the chip can update
            // immediately and so a grant-consume failure can fall back to IPC.
            if matches!(
                purpose,
                GrantPurpose::WorkingFolder | GrantPurpose::ChatFolder | GrantPurpose::EngineFile
            ) {
                Some(path.to_string_lossy().into_owned())
            } else {
                None
            }
        }),
    }))
}

#[tauri::command]
pub(crate) fn open_selected_path(
    app: AppHandle,
    state: State<'_, AppState>,
    grant_id: String,
) -> Result<(), String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| error.to_string())
}
