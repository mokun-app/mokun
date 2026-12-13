//! Indexed folders as open roots for `open_managed_path`.
//!
//! The document index keeps folders searchable that lie outside the app's own
//! roots: a project's read-only paths and working folders picked in an earlier
//! app session. Their files show up in Customize › Index and in citations, so
//! the user must be able to open them, as on the Mac. The list comes from this
//! app's live runtime connections, natively and token-authenticated
//! (`getProjectKnowledgeStatus`) — the renderer neither supplies it nor picks
//! the connection: a displayed path is still data, not authority.

use std::path::PathBuf;

use crate::runtime_connection::{ConnectionManager, IpcRequest};

/// Folders the index keeps searchable, plus the named failed files of folders
/// no open chat uses any more (`other.errors` — they have no folder row).
pub fn index_roots_from_status(status: &serde_json::Value) -> Vec<PathBuf> {
    let absolute = |value: Option<&serde_json::Value>| {
        value
            .and_then(serde_json::Value::as_str)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let sources = status
        .get("sources")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|source| absolute(source.get("path")));
    let leftover_files = status
        .get("other")
        .and_then(|other| other.get("errors"))
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|error| absolute(error.get("path")));
    sources.chain(leftover_files).collect()
}

/// Ask every live runtime connection for its indexed roots. A failing
/// connection contributes none, so the open fails closed.
pub async fn fetch_index_roots(connections: &ConnectionManager) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    for connection_id in connections.connection_ids().await {
        let request = IpcRequest {
            id: format!("tauri-index-roots-{}", uuid::Uuid::new_v4()),
            method: "getProjectKnowledgeStatus".to_owned(),
            params: None,
            session_id: None,
        };
        if let Ok(response) = connections.execute(&connection_id, request).await {
            if let Some(status) = response.result.as_ref() {
                roots.extend(index_roots_from_status(status));
            }
        }
    }
    roots
}
