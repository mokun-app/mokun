//! Whether stopping a runtime would lose something: the runtime's one answer at
//! `/api/activity` (chats, script runs, sub-agents, index passes, syncs,
//! downloads), an observing route that does not keep a shared runtime alive.

use super::{fetch_state, is_busy};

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
