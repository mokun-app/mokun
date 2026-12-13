//! Design tab "Continue in Code": the runtime writes the hand-off INTO the
//! code folder the user chose (`<target>/.mokun/design-handoff/<slug>/`).
//!
//! Threat class `files`: the target is a write destination, so it comes only
//! from the user — a folder picked in the native dialog (one-shot `Workspace`
//! grant) or a recent code workspace (durable native lease) — and is resolved
//! here. The renderer names neither a path nor a target, and the generic
//! transport refuses a `prepareDesignHandoff` target (`renderer_paths`).
//! Mokun's own data folder (Chat Workspace, Chat Projects) is never a code
//! project and is refused. What goes into the folder stays runtime-owned.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use crate::recent_workspaces::{self, RecentWorkspace};
use crate::runtime_connection::{IpcRequest, IpcResponse};
use crate::{consume_grant, AppState, GrantPurpose};

const HANDOFF_METHOD: &str = "prepareDesignHandoff";

/// Native refusals are the runtime's own failure codes (`design-error.ts`):
/// the client words them in its UI language, this side never does.
const ERR_CHOOSE_FOLDER: &str = "choose_code_folder";
const ERR_FOLDER_MISSING: &str = "code_folder_missing";
const ERR_FOLDER_RESERVED: &str = "code_folder_reserved";

/// A canonical target inside Mokun's data folder is not a code project.
pub fn handoff_target_refused(target: &Path, data_root: &Path) -> bool {
    let root =
        recent_workspaces::canonical_path(data_root).unwrap_or_else(|_| data_root.to_path_buf());
    target.starts_with(&root)
}

/// The runtime answered a design action with `{ success: true, … }`.
pub fn design_action_succeeded(response: &IpcResponse) -> bool {
    response
        .result
        .as_ref()
        .and_then(|result| result.get("success"))
        .and_then(serde_json::Value::as_bool)
        == Some(true)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesignHandoffOutcome {
    /// The runtime's `prepareDesignHandoff` envelope, unchanged.
    pub response: IpcResponse,
    /// The target as a recent code workspace (its lease opens the Code tab);
    /// only after a successful hand-off.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace: Option<RecentWorkspace>,
}

fn resolve_target(
    state: &AppState,
    grant_id: Option<&str>,
    recent_id: Option<&str>,
) -> Result<PathBuf, String> {
    let target = match (grant_id, recent_id) {
        (Some(grant_id), _) => consume_grant(state, grant_id, GrantPurpose::Workspace, true)?,
        (None, Some(recent_id)) => {
            let _guard = state
                .recent_workspaces
                .lock()
                .map_err(|_| "recent workspace store is unavailable".to_owned())?;
            let entry = recent_workspaces::find(&recent_workspaces::mokun_data_root()?, recent_id)?;
            recent_workspaces::canonical_path(Path::new(&entry.display_path))
                .map_err(|_| ERR_FOLDER_MISSING.to_owned())?
        }
        (None, None) => return Err(ERR_CHOOSE_FOLDER.to_owned()),
    };
    if handoff_target_refused(&target, &recent_workspaces::mokun_data_root()?) {
        return Err(ERR_FOLDER_RESERVED.to_owned());
    }
    Ok(target)
}

/// Resolve the chosen code folder (picker grant or recent lease), forward
/// `prepareDesignHandoff { id, target }`, and on success record the folder as
/// the most recent code workspace for the Code tab to open.
#[tauri::command]
pub async fn prepare_design_handoff_into_workspace(
    state: State<'_, AppState>,
    connection_id: String,
    project_id: String,
    grant_id: Option<String>,
    recent_id: Option<String>,
) -> Result<DesignHandoffOutcome, String> {
    let target = resolve_target(&state, grant_id.as_deref(), recent_id.as_deref())?;
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: HANDOFF_METHOD.to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "id": project_id, "target": target })),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    let workspace = if design_action_succeeded(&response) {
        let _guard = state
            .recent_workspaces
            .lock()
            .map_err(|_| "recent workspace store is unavailable".to_owned())?;
        Some(recent_workspaces::record(
            &recent_workspaces::mokun_data_root()?,
            &target,
        )?)
    } else {
        None
    };
    Ok(DesignHandoffOutcome {
        response,
        workspace,
    })
}
