//! MCP Bundle (`.mcpb` / `.dxt`) install through the native file picker.
//!
//! Threat class `files`: the archive comes from a one-shot `Open` picker
//! grant. A preview consumes the grant and keeps the resolved path here under
//! a fresh opaque token; the install consumes that token. The renderer never
//! learns the path. Manifest, digest check, extraction and the server entry
//! stay in the runtime (`mcp/mcpb-install.ts`).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::State;

use crate::runtime_connection::IpcRequest;
use crate::{consume_grant, project_addressing, resolve_project_root, AppState, GrantPurpose};

/// How long a previewed bundle waits for its install (the user fills in questions meanwhile).
const PREVIEW_TTL: Duration = Duration::from_secs(60 * 60);

#[derive(Default)]
pub struct McpBundlePaths {
    paths: Mutex<HashMap<String, (PathBuf, Instant)>>,
}

impl McpBundlePaths {
    fn insert(&self, path: PathBuf) -> String {
        let token = uuid::Uuid::new_v4().to_string();
        let mut paths = self.paths.lock().expect("bundle paths lock");
        paths.retain(|_, (_, at)| at.elapsed() <= PREVIEW_TTL);
        paths.insert(token.clone(), (path, Instant::now()));
        token
    }

    fn take(&self, token: &str) -> Result<PathBuf, String> {
        let (path, at) = self
            .paths
            .lock()
            .expect("bundle paths lock")
            .remove(token)
            .ok_or_else(|| "unknown, expired, or already used bundle token".to_owned())?;
        if at.elapsed() > PREVIEW_TTL {
            return Err("unknown, expired, or already used bundle token".to_owned());
        }
        Ok(path)
    }
}

/// Preview a picked bundle; answers `{ token, preview }` for the install.
#[tauri::command]
pub async fn preview_mcp_bundle_from_grant(
    state: State<'_, AppState>,
    bundles: State<'_, McpBundlePaths>,
    connection_id: String,
    grant_id: String,
) -> Result<serde_json::Value, String> {
    let path = consume_grant(&state, &grant_id, GrantPurpose::Open, false)?;
    let response = state
        .connections
        .execute(
            &connection_id,
            IpcRequest {
                id: format!("tauri-mcpb-{}", uuid::Uuid::new_v4()),
                method: "previewMcpBundle".to_owned(),
                session_id: None,
                params: Some(serde_json::json!({ "archivePath": path.to_string_lossy() })),
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    let preview = response.result.unwrap_or(serde_json::Value::Null);
    Ok(serde_json::json!({ "token": bundles.insert(path), "preview": preview }))
}

/// Install the previewed bundle; the runtime refuses it when the digest moved.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn install_mcp_bundle(
    state: State<'_, AppState>,
    bundles: State<'_, McpBundlePaths>,
    connection_id: String,
    token: String,
    expected_digest: String,
    user_config: Option<serde_json::Value>,
    scope: Option<String>,
    project_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let path = bundles.take(&token)?;
    let mut params = serde_json::json!({
        "archivePath": path.to_string_lossy(),
        "expectedDigest": expected_digest,
        "waitForAttach": false,
    });
    if let Some(config) = user_config.filter(serde_json::Value::is_object) {
        params["userConfig"] = config;
    }
    if scope.as_deref() == Some("global") {
        params["scope"] = serde_json::Value::String("global".to_owned());
    }
    let mut request = IpcRequest {
        id: format!("tauri-mcpb-{}", uuid::Uuid::new_v4()),
        method: "installMcpBundle".to_owned(),
        session_id: None,
        params: Some(params),
    };
    if let Some(project_id) = project_id {
        let root = resolve_project_root(&state, &connection_id, &project_id).await?;
        project_addressing::address_request(&mut request, &root)?;
    }
    let response = state
        .connections
        .execute(&connection_id, request)
        .await
        .map_err(|error| error.to_string())?;
    Ok(response.result.unwrap_or(serde_json::Value::Null))
}
