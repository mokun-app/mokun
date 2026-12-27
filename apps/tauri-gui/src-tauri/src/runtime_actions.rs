//! Forwarding renderer actions to the runtime.

use tauri::{AppHandle, State};

use crate::app_state::{run_blocking, AppState};
use crate::runtime_connection::{refusal_envelope, ConnectionError, IpcRequest, IpcResponse};
use crate::settings_secrets::inject_settings_secrets;
use crate::{project_addressing, renderer_paths, runtime_successor};

#[tauri::command]
pub(crate) async fn execute_runtime_action(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    mut request: IpcRequest,
    project_id: Option<String>,
) -> Result<IpcResponse, String> {
    // Host paths come only from native grants (fail closed); one table.
    if let Some(key) = renderer_paths::renderer_path_key(&request) {
        return Err(format!(
            "{}.{key} must come from the native picker",
            request.method
        ));
    }
    // A project is named by id; the root is the one the runtime lists for it.
    if let Some(project_id) = project_id {
        // Refused as ending, the listing answers for the request: the renderer sends it again.
        let listing = state
            .connections
            .execute(&connection_id, list_projects())
            .await;
        let listing = match listing {
            Ok(listing) => listing,
            Err(error) => {
                return named_refusal(&request.id, Err(error)).map_err(|error| error.to_string())
            }
        };
        let root = project_root(listing, &project_id)?;
        project_addressing::address_request(&mut request, &root)?;
    }
    // Only secret-bearing methods are touched; every other call keeps its
    // original params (including `undefined`) byte-for-byte.
    // Keychain reads block, so they run off the async worker.
    if matches!(request.method.as_str(), "updateSettings" | "patchSettings") {
        let method = request.method.clone();
        let params = request.params.take();
        request.params = Some(
            run_blocking(app, move |state| {
                Ok(inject_settings_secrets(&method, params, &state.credentials))
            })
            .await?,
        );
    }
    let id = request.id.clone();
    let answer = state.connections.execute(&connection_id, request).await;
    named_refusal(&id, answer).map_err(|error| error.to_string())
}

/// A refusal that says why (`reason`) or that the method does not exist ran
/// nothing: it reaches the renderer as the runtime's own envelope. Any other
/// failure stays a transport error, whose outcome the renderer treats as unknown.
pub(crate) fn named_refusal(
    request_id: &str,
    answer: Result<IpcResponse, ConnectionError>,
) -> Result<IpcResponse, ConnectionError> {
    match answer {
        Err(ConnectionError::Refused { ref error, .. })
            if error.reason.is_some() || error.code == 404 =>
        {
            refusal_envelope(request_id, answer)
        }
        other => other,
    }
}

fn list_projects() -> IpcRequest {
    IpcRequest {
        id: format!("tauri-project-{}", uuid::Uuid::new_v4()),
        method: "listProjects".to_owned(),
        session_id: None,
        params: None,
    }
}

fn project_root(listing: IpcResponse, project_id: &str) -> Result<String, String> {
    project_addressing::project_root(
        &listing.result.unwrap_or(serde_json::Value::Null),
        project_id,
    )
}

/// The root of chat project `project_id`, as the runtime lists it (`project_addressing`), for a
/// command of the shell's own.
pub(crate) async fn resolve_project_root(
    state: &AppState,
    connection_id: &mut String,
    project_id: &str,
) -> Result<String, String> {
    let listing = runtime_successor::execute(state, connection_id, list_projects())
        .await
        .map_err(|error| error.to_string())?;
    project_root(listing, project_id)
}

/// Cancel the runtime action sent under `request_id` (the renderer's abort of one request). The
/// runtime sees the caller give up and starts nothing new; the renderer's pending call
/// answers with a cancelled error.
#[tauri::command]
pub(crate) fn cancel_runtime_action(state: State<'_, AppState>, request_id: String) -> bool {
    state.connections.cancel_action(&request_id)
}

#[tauri::command]
pub(crate) async fn disconnect_runtime(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    state
        .connections
        .disconnect(&connection_id)
        .await
        .map_err(|error| error.to_string())
}
