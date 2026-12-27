//! Commands that spend a picker grant on a runtime action; the renderer never
//! receives the path.

use std::path::PathBuf;

use tauri::State;

use crate::app_state::AppState;
use crate::grants::{consume_grant, restore_grant, take_grant, GrantPurpose};
use crate::recent_workspaces;
use crate::runtime_connection::{refusal_envelope, IpcRequest, IpcResponse};

/// Consume a picker grant and forward the authorized document path to the
/// canonical runtime project action. The renderer never receives the path.
#[tauri::command]
pub(crate) async fn attach_project_document_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    project_id: String,
    grant_id: String,
    filename: Option<String>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::ProjectDocument, false)?;
    let mut params = serde_json::json!({ "id": project_id, "path": path });
    if let Some(filename) = filename {
        params["filename"] = serde_json::Value::String(filename);
    }
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "attachChatProjectDocument".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Consume a design-system picker grant (a folder or a file, as picked) and
/// forward the authorized path to the runtime's `importDesignSystem`. The
/// renderer never receives the path.
#[tauri::command]
pub(crate) async fn import_design_system_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    directory: bool,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::DesignSystem, directory)?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "importDesignSystem".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "path": path })),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Every grant of one kind, consumed; the first invalid one fails the call.
fn consume_design_source_grants(
    state: &AppState,
    grants: Option<&Vec<String>>,
    directory: bool,
) -> Result<Vec<PathBuf>, String> {
    grants
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .map(|grant_id| consume_grant(state, grant_id, GrantPurpose::DesignSource, directory))
        .collect()
}

/// "Set up your design system": consume the picked folders / `.fig` files /
/// PowerPoint templates / assets and forward them with the typed fields to the runtime's
/// `createDesignSystemSetupProject`: it clones GitHub URLs itself (with the
/// user's git credentials), captures website addresses (`urls`) once, creates
/// the design_system project and attaches its brief files and read-only paths
/// host-side — the renderer never receives or relays a path.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn prepare_design_system_setup_from_grants(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
    blurb: Option<String>,
    notes: Option<String>,
    github_urls: Option<Vec<String>>,
    urls: Option<Vec<String>>,
    folder_grants: Option<Vec<String>>,
    fig_grants: Option<Vec<String>>,
    office_grants: Option<Vec<String>>,
    asset_grants: Option<Vec<String>>,
) -> Result<IpcResponse, String> {
    let folders = consume_design_source_grants(&state, folder_grants.as_ref(), true)?;
    let fig_files = consume_design_source_grants(&state, fig_grants.as_ref(), false)?;
    let office_files = consume_design_source_grants(&state, office_grants.as_ref(), false)?;
    let asset_files = consume_design_source_grants(&state, asset_grants.as_ref(), false)?;
    let mut params = serde_json::json!({
        "name": name,
        "githubUrls": github_urls.unwrap_or_default(),
        "urls": urls.unwrap_or_default(),
        "folders": folders,
        "figFiles": fig_files,
        "officeFiles": office_files,
        "assetFiles": asset_files,
    });
    if let Some(blurb) = blurb {
        params["blurb"] = serde_json::Value::String(blurb);
    }
    if let Some(notes) = notes {
        params["notes"] = serde_json::Value::String(notes);
    }
    let id = format!("tauri-grant-{}", uuid::Uuid::new_v4());
    let request = IpcRequest {
        id: id.clone(),
        method: "createDesignSystemSetupProject".to_owned(),
        session_id: None,
        params: Some(params),
    };
    let answer = state.connections.execute(&connection_id, request).await;
    refusal_envelope(&id, answer).map_err(|error| error.to_string())
}

/// Consume a picker grant and append the authorized read-only path to the
/// project manifest through the canonical runtime action. The renderer never
/// receives the path.
#[tauri::command]
pub(crate) async fn attach_project_read_only_path_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    project_id: String,
    grant_id: String,
    label: Option<String>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::ProjectReadOnlyPath, true)?;
    let mut params = serde_json::json!({ "id": project_id, "path": path });
    if let Some(label) = label {
        params["label"] = serde_json::Value::String(label);
    }
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "attachChatProjectReadOnlyPath".to_owned(),
                session_id: None,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Look at a folder grant without consuming it and forward the authorized path
/// to the runtime's read-only `getFolderIndexPlan`; the confirmation that
/// follows still adds the folder with the same grant. The renderer never
/// receives the path.
#[tauri::command]
pub(crate) async fn get_folder_index_plan_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    purpose: GrantPurpose,
) -> Result<IpcResponse, String> {
    if !matches!(
        purpose,
        GrantPurpose::ProjectReadOnlyPath | GrantPurpose::WorkingFolder
    ) {
        return Err("path grant is not a folder to index".to_owned());
    }
    let grant = take_grant(&state, &grant_id, purpose, true)?;
    let path = recent_workspaces::canonical_path(&grant.path)
        .map_err(|error| format!("selected path is unavailable: {error}"));
    restore_grant(&state, &grant_id, grant);
    let path = path?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "getFolderIndexPlan".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "path": path })),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Consume a picker grant and attach the authorized directory as the chat
/// session's working folder through the canonical runtime action. The renderer
/// never receives the path beyond the display copy it already had; it names
/// the displayed chat as `session_id` (session-scoped envelope).
#[tauri::command]
pub(crate) async fn set_working_folder_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    session_id: Option<String>,
    project_id: Option<String>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::WorkingFolder, true)?;
    // With a project id the folder is the project's, for every chat of it.
    let session_id = if project_id.is_none() {
        session_id
    } else {
        None
    };
    let (method, params) = match project_id {
        Some(id) => (
            "setChatProjectWorkingFolder",
            serde_json::json!({ "id": id, "path": path }),
        ),
        None => ("setChatWorkingFolder", serde_json::json!({ "path": path })),
    };
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: method.to_owned(),
                session_id,
                params: Some(params),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    recent_workspaces::remember_granted_folder(
        &mut state.granted_folders.lock().expect("granted folders lock"),
        path,
    );
    Ok(response)
}
