//! What the tray asks of the background chat-space runtime while a code project
//! is in front.

use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, State};

use crate::keep_alive::KeepAliveRuntimes;
use crate::runtime_successor::{is_ending_envelope, once_more, SUCCESSOR_WAIT};

/// @provenance design: a status poll or a tray click answers at once or not at all.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

/// Methods the webview may send to the background chat-space runtime: its status, the pause
/// switch, starting an agent, and reading the agents of a chat project (a link to a chat-space
/// agent is resolved there while a code project is in front).
const TRAY_METHODS: [&str; 4] = [
    "getAgentsStatus",
    "setAgentsPaused",
    "runAgent",
    "listAgents",
];

pub fn tray_method_allowed(method: &str) -> bool {
    TRAY_METHODS.contains(&method)
}

/// One action call to the runtime at `(port, token)`: its envelope, `None` when it gives none.
pub(crate) async fn post_tray(
    (port, token): (u16, String),
    request: &Value,
    ui_locale: Option<&str>,
) -> Result<Option<Value>, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|error| error.to_string())?;
    let post = crate::runtime_connection::with_client_headers(
        client
            .post(format!("http://127.0.0.1:{port}/api/action"))
            .header("X-Mokun-Token", token),
        ui_locale,
    );
    let Ok(response) = post.json(request).send().await else {
        return Ok(None);
    };
    Ok(response.json::<Value>().await.ok())
}

/// `Ok(None)`: no envelope; `Err`: an error envelope.
pub(crate) fn tray_result(envelope: Option<Value>) -> Result<Option<Value>, String> {
    let Some(envelope) = envelope else {
        return Ok(None);
    };
    if let Some(message) = envelope["error"]["message"].as_str() {
        return Err(message.to_owned());
    }
    Ok(envelope.get("result").cloned())
}

fn request_of(method: &str, params: Option<Value>) -> Value {
    let mut request = serde_json::json!({ "id": "tray-status", "method": method });
    if let Some(params) = params {
        request["params"] = params;
    }
    request
}

/// The agents status of the background chat-space runtime (`getAgentsStatus`), or null when none
/// runs or it does not answer: the tray lists its waiting runs while a code project is open.
/// A poll does not wait for a successor; the next one asks it.
#[tauri::command]
pub async fn background_chat_status(
    runtimes: State<'_, KeepAliveRuntimes>,
    ui_locale: Option<String>,
) -> Result<Option<Value>, String> {
    let Some(endpoint) = runtimes.chat_space_endpoint().await else {
        return Ok(None);
    };
    let request = request_of("getAgentsStatus", None);
    let envelope = post_tray(endpoint, &request, ui_locale.as_deref()).await;
    Ok(envelope.and_then(tray_result).unwrap_or(None))
}

/// A tray action for a row that came from the background chat-space runtime (run an agent, pause or
/// resume all): it goes to that runtime, not the one in front. Errors when none runs.
#[tauri::command]
pub async fn background_chat_action(
    app: AppHandle,
    runtimes: State<'_, KeepAliveRuntimes>,
    method: String,
    params: Option<Value>,
    ui_locale: Option<String>,
) -> Result<Value, String> {
    if !tray_method_allowed(&method) {
        return Err(format!("method not available to the tray: {method}"));
    }
    let not_running = || "the background chat runtime is not running".to_owned();
    let endpoint = runtimes
        .chat_space_endpoint()
        .await
        .ok_or_else(not_running)?;
    let refused = endpoint.1.clone();
    let request = request_of(&method, params);
    let (request, ui_locale) = (&request, ui_locale.as_deref());
    let (runtimes, app, refused) = (&*runtimes, &app, refused.as_str());
    let (_, envelope) = once_more(
        endpoint,
        |endpoint| post_tray(endpoint, request, ui_locale),
        |answer| matches!(answer, Ok(Some(envelope)) if is_ending_envelope(envelope)),
        || runtimes.chat_space_successor(app, refused),
        SUCCESSOR_WAIT,
    )
    .await;
    tray_result(envelope?)?.ok_or_else(not_running)
}
