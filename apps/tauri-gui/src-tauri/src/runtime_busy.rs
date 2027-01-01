//! Whether stopping a runtime would lose something: the runtime's one answer at
//! `/api/activity` (chats, script runs, sub-agents, index passes, syncs,
//! downloads), an observing route that does not keep a shared runtime alive.

use tauri::{AppHandle, Manager};

use super::{fetch_state, is_busy, probe_client, Endpoint};
use crate::app_state::AppState;
use crate::keep_alive::KeepAliveRuntimes;

/// True when the runtime says so, or gives no answer. A runtime without the
/// route (404) is judged by its chats' rows in `/api/state`.
pub async fn holds_work(client: &reqwest::Client, port: u16, token: &str) -> bool {
    let sent = client
        .get(format!("http://127.0.0.1:{port}/api/activity"))
        .header("X-Mokun-Token", token)
        .send()
        .await;
    let Ok(response) = sent else {
        return true;
    };
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        let state = fetch_state(client, port, token).await;
        return state.as_ref().and_then(is_busy) != Some(false);
    }
    if !response.status().is_success() {
        return true;
    }
    let body = response.json::<serde_json::Value>().await.ok();
    body.and_then(|body| body["busy"].as_bool()) != Some(false)
}

/// Every runtime a quit ends: the one in front, the parked ones and the background ones. One that
/// is still starting holds its lock and runs nothing yet.
async fn ended_by_quit(app: &AppHandle) -> Vec<Endpoint> {
    let state = app.state::<AppState>();
    let front = state.runtime.try_lock().ok().and_then(|owned| {
        owned.as_ref().map(|owned| Endpoint {
            workspace: owned.workspace.clone(),
            port: owned.process.payload().port,
            token: owned.process.payload().token.clone(),
        })
    });
    let mut all: Vec<Endpoint> = front.into_iter().collect();
    if let Ok(pool) = state.pool.try_lock() {
        all.extend(pool.endpoints());
    }
    all.extend(app.state::<KeepAliveRuntimes>().endpoints().await);
    all
}

/// What a quit would end, by name: the runtimes' own `running` rows (`/api/activity`), as they say them.
#[tauri::command]
pub async fn probe_running_work(app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    let client = probe_client().ok_or_else(|| "probe client unavailable".to_owned())?;
    let endpoints = ended_by_quit(&app).await;
    let probes = endpoints
        .iter()
        .map(|endpoint| running_rows(&client, endpoint.port, &endpoint.token));
    Ok(futures_util::future::join_all(probes).await.concat())
}

async fn running_rows(client: &reqwest::Client, port: u16, token: &str) -> Vec<serde_json::Value> {
    let sent = client
        .get(format!("http://127.0.0.1:{port}/api/activity"))
        .header("X-Mokun-Token", token)
        .send()
        .await;
    let Ok(response) = sent else {
        return Vec::new();
    };
    let body = response.json::<serde_json::Value>().await.ok();
    body.and_then(|body| body["running"].as_array().cloned())
        .unwrap_or_default()
}
