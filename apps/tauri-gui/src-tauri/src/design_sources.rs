//! Design tab project context: a repository linked to an open design.
//!
//! Threat class `files`: a project's brief files, documents and read-only
//! folders come from the user's picker grants or from a folder the runtime
//! prepared itself (a shallow clone `fetchDesignSource` returns). A path the
//! renderer names would let the page put any readable folder into a project,
//! so the generic transport refuses it (`renderer_paths`). The clone is
//! fetched and attached here in one command; the renderer names only the
//! project and the repository link and never sees the path.

use serde::Serialize;
use tauri::State;

use crate::design_handoff::design_action_succeeded;
use crate::runtime_connection::{refusal_envelope, IpcRequest, IpcResponse};
use crate::runtime_successor;
use crate::AppState;

const FETCH_METHOD: &str = "fetchDesignSource";
const ATTACH_METHOD: &str = "attachChatProjectReadOnlyPath";

/// The folder a successful `fetchDesignSource` answered with.
pub fn fetched_path(response: &IpcResponse) -> Option<String> {
    if !design_action_succeeded(response) {
        return None;
    }
    response
        .result
        .as_ref()?
        .get("path")?
        .as_str()
        .filter(|path| !path.is_empty())
        .map(str::to_owned)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesignRepositoryLink {
    /// The last runtime answer: the attach, or the fetch that failed first.
    pub response: IpcResponse,
    /// The repository is now read-only context of the project.
    pub linked: bool,
}

async fn run(
    state: &AppState,
    connection_id: &mut String,
    method: &str,
    params: serde_json::Value,
) -> Result<IpcResponse, String> {
    let id = format!("tauri-grant-{}", uuid::Uuid::new_v4());
    let request = IpcRequest {
        id: id.clone(),
        method: method.to_owned(),
        session_id: None,
        params: Some(params),
    };
    let answer = runtime_successor::execute(state, connection_id, request).await;
    refusal_envelope(&id, answer).map_err(|error| error.to_string())
}

/// Fetch a repository with the runtime (shallow, the user's own git sign-in)
/// and attach the clone as read-only context of an open design.
#[tauri::command]
pub async fn link_design_repository(
    state: State<'_, AppState>,
    mut connection_id: String,
    project_id: String,
    url: String,
) -> Result<DesignRepositoryLink, String> {
    let fetched = run(
        &state,
        &mut connection_id,
        FETCH_METHOD,
        serde_json::json!({ "url": url }),
    )
    .await?;
    let Some(path) = fetched_path(&fetched) else {
        return Ok(DesignRepositoryLink {
            response: fetched,
            linked: false,
        });
    };
    let attached = run(
        &state,
        &mut connection_id,
        ATTACH_METHOD,
        serde_json::json!({ "id": project_id, "path": path }),
    )
    .await?;
    Ok(DesignRepositoryLink {
        linked: design_action_succeeded(&attached),
        response: attached,
    })
}
