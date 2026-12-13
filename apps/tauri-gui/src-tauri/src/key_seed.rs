//! Hands a runtime the provider keys right after it starts — Swift
//! `RuntimeKeySeed`. Keys live only in the OS credential store and in the
//! memory of a runtime they were handed to; the runtime's settings on disk keep
//! them blank. Without this hand-over every runtime this shell starts — at
//! launch, after an update, a background runtime for agents — calls its
//! provider with an empty key until the user saves settings again. The
//! runtime is told at spawn (`MOKUN_PROVIDER_KEYS_FROM_HOST`) and holds its
//! submits until the keys arrive.

use std::future::Future;
use std::time::Duration;

use serde_json::{json, Value};

/// Env var that tells the runtime a host hands it the keys after start.
pub const KEYS_FROM_HOST_ENV: &str = "MOKUN_PROVIDER_KEYS_FROM_HOST";

/// One local round trip to a runtime that has just printed its ready line.
/// @provenance cap
const ACTION_TIMEOUT: Duration = Duration::from_secs(30);

/// Reads the runtime's settings, lets `fill` lay the stored keys over them and
/// writes them back. False when the runtime did not take them; the next save
/// of settings in the window hands them over again.
pub async fn seed<F, Fut>(port: u16, token: &str, fill: F) -> bool
where
    F: FnOnce(Value) -> Fut,
    Fut: Future<Output = Option<Value>>,
{
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .timeout(ACTION_TIMEOUT)
        .build()
    else {
        return false;
    };
    let Some(current) = action(&client, port, token, "getSettings", json!({})).await else {
        return false;
    };
    let Some(params) = fill(json!({ "settings": current })).await else {
        return false;
    };
    action(&client, port, token, "updateSettings", params)
        .await
        .is_some()
}

/// One `/api/action` call: its `result` on success, `None` on any failure.
async fn action(
    client: &reqwest::Client,
    port: u16,
    token: &str,
    method: &str,
    params: Value,
) -> Option<Value> {
    let request = json!({ "id": format!("key-seed-{method}"), "method": method, "params": params });
    let response = client
        .post(format!("http://127.0.0.1:{port}/api/action"))
        .header("X-Mokun-Token", token)
        .json(&request)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let envelope: Value = response.json().await.ok()?;
    if envelope.get("error").is_some_and(|error| !error.is_null()) {
        return None;
    }
    Some(envelope.get("result").cloned().unwrap_or_else(|| json!({})))
}
