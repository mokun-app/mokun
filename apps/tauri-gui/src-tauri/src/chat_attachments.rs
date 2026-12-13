//! Chat composer attachments: native multi-file picker, OS file drops and
//! the grant-consuming `attach {path}` bridge.
//!
//! Threat class `files`: every chat-attachment path is chosen by the user in
//! the OS dialog or dropped by the user onto the main window, kept behind a
//! one-shot `ChatAttachment` grant, and resolved only here. The renderer
//! sees names and opaque grant ids — never a path it could replay — and may
//! not send `attach` with a `path` through the generic transport
//! (`renderer_paths`). Admission, classification and limits stay
//! in the runtime attachment plane.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex as StdMutex;
use std::time::Instant;

use serde::Serialize;
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, Runtime, State, Window, WindowEvent};
use tauri_plugin_dialog::DialogExt;

use crate::runtime_connection::{IpcRequest, IpcResponse};
use crate::{consume_grant, grant_ttl, AppState, GrantPurpose, PathGrant, SelectedPathGrant};

/// Renderer event carrying drop hover positions and drop grants.
pub const CHAT_DROP_EVENT: &str = "mokun://chat-drop";

/// Grant-table bound per gesture (not the runtime's attachment limit, which
/// stays runtime-owned): one drop/pick can never flood the grant map.
pub const MAX_GRANTS_PER_GESTURE: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RejectedDrop {
    pub name: String,
    /// `folder` | `unavailable` | `limit`
    pub reason: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum ChatDropEvent {
    Hover {
        x: f64,
        y: f64,
    },
    Leave,
    Drop {
        x: f64,
        y: f64,
        grants: Vec<SelectedPathGrant>,
        rejected: Vec<RejectedDrop>,
    },
}

fn display_name(path: &std::path::Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

/// Issue one-shot `ChatAttachment` grants for user-chosen files. Folders and
/// missing paths are refused with a reason; expired grants are pruned first.
pub fn issue_chat_attachment_grants(
    grants: &StdMutex<HashMap<String, PathGrant>>,
    paths: &[PathBuf],
) -> (Vec<SelectedPathGrant>, Vec<RejectedDrop>) {
    let mut issued = Vec::new();
    let mut rejected = Vec::new();
    let mut table = grants.lock().expect("grants lock");
    table.retain(|_, grant| grant.created_at.elapsed() <= grant_ttl(grant.purpose));
    for (index, path) in paths.iter().enumerate() {
        let name = display_name(path);
        if index >= MAX_GRANTS_PER_GESTURE {
            rejected.push(RejectedDrop {
                name,
                reason: "limit",
            });
            continue;
        }
        match std::fs::metadata(path) {
            Ok(meta) if meta.is_dir() => rejected.push(RejectedDrop {
                name,
                reason: "folder",
            }),
            Ok(meta) if meta.is_file() => {
                let grant_id = uuid::Uuid::new_v4().to_string();
                table.insert(
                    grant_id.clone(),
                    PathGrant {
                        path: path.clone(),
                        purpose: GrantPurpose::ChatAttachment,
                        directory: false,
                        created_at: Instant::now(),
                    },
                );
                issued.push(SelectedPathGrant {
                    grant_id,
                    name,
                    recent_id: None,
                    display_path: None,
                });
            }
            _ => rejected.push(RejectedDrop {
                name,
                reason: "unavailable",
            }),
        }
    }
    (issued, rejected)
}

/// Main-window OS drag/drop → renderer event (hover positions, drop grants).
pub fn handle_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    let WindowEvent::DragDrop(drag) = event else {
        return;
    };
    let payload = match drag {
        DragDropEvent::Enter { position, .. } | DragDropEvent::Over { position } => {
            ChatDropEvent::Hover {
                x: position.x,
                y: position.y,
            }
        }
        DragDropEvent::Drop { paths, position } => {
            let state = window.state::<AppState>();
            let (grants, rejected) = issue_chat_attachment_grants(&state.grants, paths);
            ChatDropEvent::Drop {
                x: position.x,
                y: position.y,
                grants,
                rejected,
            }
        }
        DragDropEvent::Leave => ChatDropEvent::Leave,
        _ => return,
    };
    let _ = window.emit_to("main", CHAT_DROP_EVENT, payload);
}

/// Native multi-file picker for chat attachments. Returns grants only.
#[tauri::command]
pub async fn show_chat_attachment_picker(
    app: AppHandle,
    state: State<'_, AppState>,
    title: Option<String>,
) -> Result<Vec<SelectedPathGrant>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Vec<PathBuf>>();
    app.dialog()
        .file()
        .set_title(title.as_deref().unwrap_or_default())
        .pick_files(move |picked| {
            let paths = picked
                .unwrap_or_default()
                .into_iter()
                .filter_map(|file| file.into_path().ok())
                .collect();
            let _ = tx.send(paths);
        });
    let paths = rx.await.map_err(|_| "file picker unavailable".to_owned())?;
    let (grants, _rejected) = issue_chat_attachment_grants(&state.grants, &paths);
    Ok(grants)
}

/// Consume a chat-attachment grant for a new design's brief: the runtime keeps
/// the file in the project (`addChatProjectBriefFile`) and the project's own
/// runtime sends it with the brief. The renderer never receives the path.
#[tauri::command]
pub async fn attach_brief_file_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    project_id: String,
    grant_id: String,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::ChatAttachment, false)?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "addChatProjectBriefFile".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "id": project_id, "path": path })),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Consume a chat-attachment grant (a picked or dropped file) and copy it into a chat project's
/// files (`addChatProjectLibraryFile`). The renderer never receives the path; the runtime
/// answers refusals (size, count, a path inside the project) in its own words.
#[tauri::command]
pub async fn add_project_library_file_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    project_id: String,
    grant_id: String,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::ChatAttachment, false)?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "addChatProjectLibraryFile".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "id": project_id, "path": path })),
            },
        )
        .await
        .map_err(|error| error.to_string())
}

/// Consume a chat-attachment grant and forward the canonical runtime
/// `attach {path}` action. The renderer never receives the path. `session_id`
/// is the envelope id of the chat the renderer displays (session-scoped).
#[tauri::command]
pub async fn attach_chat_file_from_grant(
    state: State<'_, AppState>,
    connection_id: String,
    grant_id: String,
    session_id: Option<String>,
) -> Result<IpcResponse, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::ChatAttachment, false)?;
    state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-grant-{}", uuid::Uuid::new_v4()),
                method: "attach".to_owned(),
                session_id,
                params: Some(serde_json::json!({ "path": path })),
            },
        )
        .await
        .map_err(|error| error.to_string())
}
