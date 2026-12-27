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

use crate::settings_secrets::{blank_secrets_patch, prune_unfilled};

/// Env var that tells the runtime a host hands it the keys after start.
pub const KEYS_FROM_HOST_ENV: &str = "MOKUN_PROVIDER_KEYS_FROM_HOST";

/// One local round trip to a runtime that has just printed its ready line.
/// @provenance cap
const ACTION_TIMEOUT: Duration = Duration::from_secs(30);

/// Why an action gave no result.
struct Failed {
    /// The runtime does not have the method.
    unknown_method: bool,
}

/// Reads the runtime's settings, lets `fill(method, params)` lay the stored keys
/// over what it lacks and writes those as a patch. False when the runtime did not
/// take them; the next save of settings in the window hands them over again. A
/// runtime without `patchSettings` gets the whole record back instead.
///
/// A runtime this shell just started holds its submits until the hand-over
/// (`KEYS_FROM_HOST_ENV`), so its write says `hostKeys` and goes even without a
/// stored key. An `attached` runtime is written only when there is a key for it.
pub async fn seed<F, Fut>(port: u16, token: &str, attached: bool, fill: F) -> bool
where
    F: Fn(&'static str, Value) -> Fut,
    Fut: Future<Output = Option<Value>>,
{
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .timeout(ACTION_TIMEOUT)
        .build()
    else {
        return false;
    };
    let runtime = Runtime {
        client,
        port,
        token,
    };
    let Ok(current) = runtime.action("getSettings", json!({})).await else {
        return false;
    };
    if let Some(done) = seed_patch(&runtime, &current, attached, &fill).await {
        return done;
    }
    let Some(params) = fill("updateSettings", json!({ "settings": current })).await else {
        return false;
    };
    runtime.action("updateSettings", params).await.is_ok()
}

/// The keys as a `patchSettings`; `None` for a runtime without that method.
async fn seed_patch<F, Fut>(
    runtime: &Runtime<'_>,
    current: &Value,
    attached: bool,
    fill: &F,
) -> Option<bool>
where
    F: Fn(&'static str, Value) -> Fut,
    Fut: Future<Output = Option<Value>>,
{
    let blanks = json!({ "patch": blank_secrets_patch(current) });
    let Some(mut params) = fill("patchSettings", blanks).await else {
        return Some(false);
    };
    prune_unfilled(&mut params["patch"]);
    if !attached {
        params["hostKeys"] = Value::Bool(true);
    } else if params["patch"].as_object().map_or(0, |patch| patch.len()) == 0 {
        return Some(true);
    }
    match runtime.action("patchSettings", params).await {
        Ok(_) => Some(true),
        Err(failed) if failed.unknown_method => None,
        Err(_) => Some(false),
    }
}

/// The router's refusal of a method it does not know: its `reason`, or the text
/// of a runtime that sends none (`isUnknownMethod` on the web side).
fn is_unknown_method(error: &Value) -> bool {
    match error["reason"].as_str() {
        Some(reason) => reason == "unknown_action",
        None => error["message"]
            .as_str()
            .is_some_and(|message| message.starts_with("Unknown action")),
    }
}

struct Runtime<'a> {
    client: reqwest::Client,
    port: u16,
    token: &'a str,
}

impl Runtime<'_> {
    /// One `/api/action` call: its `result` on success.
    async fn action(&self, method: &str, params: Value) -> Result<Value, Failed> {
        let failed = Failed {
            unknown_method: false,
        };
        let request =
            json!({ "id": format!("key-seed-{method}"), "method": method, "params": params });
        let sent = self
            .client
            .post(format!("http://127.0.0.1:{}/api/action", self.port))
            .header("X-Mokun-Token", self.token)
            .json(&request)
            .send()
            .await;
        let Ok(response) = sent else {
            return Err(failed);
        };
        let ok = response.status().is_success();
        let Ok(envelope) = response.json::<Value>().await else {
            return Err(failed);
        };
        if let Some(error) = envelope.get("error").filter(|error| !error.is_null()) {
            let unknown_method = is_unknown_method(error);
            return Err(Failed { unknown_method });
        }
        if !ok {
            return Err(failed);
        }
        Ok(envelope.get("result").cloned().unwrap_or_else(|| json!({})))
    }
}
