//! The terminal's lane to the runtime of a tab's project (Swift pinned shell
//! lane + `RuntimeManager.terminalRoots`).
//!
//! A tab's shell lives in its project's runtime, which stays warm in the pool
//! while another project is in front. The webview holds one connection, so the
//! shell-task methods go through here: to the runtime of a workspace for a new
//! shell, afterwards to the runtime named by the handle that answer carried.
//! The same record says which runtimes have a running shell the user typed
//! into: the pool neither evicts those nor puts them to sleep. The webview
//! never sees a port or token.

use std::collections::HashMap;
use std::sync::Mutex as StdMutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::State;

use crate::keep_alive::same_path;
use crate::runtime_connection::{with_client_headers, IpcRequest, IpcResponse};
use crate::runtime_pool::Endpoint;
use crate::runtime_successor::{is_ending_reason, once_more, SUCCESSOR_WAIT};
use crate::AppState;

/// The only methods this lane forwards.
pub const TERMINAL_METHODS: [&str; 5] = [
    "startInspectorShellTask",
    "readInspectorShellTask",
    "writeInspectorShellTask",
    "resizeInspectorShellTask",
    "killInspectorShellTask",
];

/// Above the longest wait a read asks the runtime for.
/// @provenance design
const ACTION_TIMEOUT: Duration = Duration::from_secs(120);

struct Held {
    port: u16,
    token: String,
    /// Shells that have not ended; true once the user typed into one.
    tasks: HashMap<String, bool>,
}

/// The runtimes terminal tabs started shells on, by the handle the webview holds.
#[derive(Default)]
pub struct TerminalRuntimes {
    held: StdMutex<HashMap<String, Held>>,
}

impl TerminalRuntimes {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Held>> {
        self.held
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
    }

    /// The handle of the runtime at `port` with `token`; one runtime keeps one handle.
    pub fn pin(&self, port: u16, token: &str) -> String {
        let mut held = self.lock();
        if let Some((handle, _)) = held
            .iter()
            .find(|(_, runtime)| runtime.port == port && runtime.token == token)
        {
            return handle.clone();
        }
        let handle = uuid::Uuid::new_v4().to_string();
        held.insert(
            handle.clone(),
            Held {
                port,
                token: token.to_owned(),
                tasks: HashMap::new(),
            },
        );
        handle
    }

    fn address(&self, handle: &str) -> Option<(u16, String)> {
        self.lock()
            .get(handle)
            .map(|runtime| (runtime.port, runtime.token.clone()))
    }

    /// Records what an answered (or, for a kill, a sent) call says about the shell.
    pub fn track(&self, handle: &str, method: &str, params: &Value, result: &Value) {
        let mut held = self.lock();
        let Some(runtime) = held.get_mut(handle) else {
            return;
        };
        let task = |value: &Value| {
            value
                .get("taskId")
                .and_then(Value::as_str)
                .map(str::to_owned)
        };
        let success = result.get("success").and_then(Value::as_bool) == Some(true);
        match method {
            "startInspectorShellTask" if success => {
                if let Some(task) = task(result) {
                    runtime.tasks.entry(task).or_insert(false);
                }
            }
            "readInspectorShellTask"
                if !success || result.get("status").and_then(Value::as_str) != Some("running") =>
            {
                if let Some(task) = task(params) {
                    runtime.tasks.remove(&task);
                }
            }
            "killInspectorShellTask" => {
                if let Some(task) = task(params) {
                    runtime.tasks.remove(&task);
                }
            }
            _ => {}
        }
    }

    /// The user typed into the shell `params` names.
    pub fn typed(&self, handle: &str, params: &Value) {
        let task = params.get("taskId").and_then(Value::as_str);
        if let Some(typed) = self
            .lock()
            .get_mut(handle)
            .zip(task)
            .and_then(|(runtime, task)| runtime.tasks.get_mut(task))
        {
            *typed = true;
        }
    }

    /// Whether the runtime at `port` with `token` has a running shell the user typed into.
    pub fn holds(&self, port: u16, token: &str) -> bool {
        self.lock().values().any(|runtime| {
            runtime.port == port
                && runtime.token == token
                && runtime.tasks.values().any(|typed| *typed)
        })
    }
}

/// The front or parked code runtime that serves `workspace`.
async fn serving(state: &AppState, workspace: &str) -> Option<Endpoint> {
    let front = state
        .runtime
        .lock()
        .await
        .as_ref()
        .filter(|owned| owned.surface == "code" && same_path(&owned.workspace, workspace))
        .map(|owned| {
            let payload = owned.process.payload();
            Endpoint {
                workspace: owned.workspace.clone(),
                port: payload.port,
                token: payload.token.clone(),
            }
        });
    if front.is_some() {
        return front;
    }
    state
        .pool
        .lock()
        .await
        .code_endpoints()
        .into_iter()
        .find(|endpoint| same_path(&endpoint.workspace, workspace))
}

/// The runtime's envelope; the refusal of an ending runtime is one too.
async fn post(port: u16, token: &str, request: &IpcRequest) -> Result<IpcResponse, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(ACTION_TIMEOUT)
        .build()
        .map_err(|error| error.to_string())?;
    let response = with_client_headers(
        client
            .post(format!("http://127.0.0.1:{port}/api/action"))
            .header("X-Mokun-Token", token),
        None,
    )
    .json(request)
    .send()
    .await
    .map_err(|error| error.to_string())?;
    let status = response.status();
    let envelope = response.json::<IpcResponse>().await;
    if status.is_success() {
        return envelope.map_err(|error| error.to_string());
    }
    match envelope {
        Ok(envelope) if refused_as_ending(&envelope) => Ok(envelope),
        _ => Err(format!("the runtime answered {status}")),
    }
}

fn refused_as_ending(envelope: &IpcResponse) -> bool {
    envelope
        .error
        .as_ref()
        .is_some_and(|error| is_ending_reason(error.reason.as_deref()))
}

/// A new shell the runtime at `port` refused as ending starts on the runtime that takes
/// `workspace` over. Returns the handle of the runtime that answered.
async fn start_shell(
    state: &AppState,
    terminals: &TerminalRuntimes,
    workspace: &str,
    first: (String, u16, String),
    request: &IpcRequest,
) -> (String, Result<IpcResponse, String>) {
    let refused = first.2.clone();
    let refused = refused.as_str();
    let ((handle, _, _), answer) = once_more(
        first,
        |(_, port, token)| async move { post(port, &token, request).await },
        |answer| matches!(answer, Ok(envelope) if refused_as_ending(envelope)),
        || async move {
            let next = serving(state, workspace).await?;
            (next.token != refused)
                .then(|| (terminals.pin(next.port, &next.token), next.port, next.token))
        },
        SUCCESSOR_WAIT,
    )
    .await;
    (handle, answer)
}

#[derive(Debug, Serialize)]
pub struct TerminalReply {
    /// Names the runtime for the shell's later calls.
    runtime: String,
    result: Value,
}

/// One shell-task call of a terminal tab: `workspace` for a new shell, `runtime` for its own.
/// `typed` marks a write to a shell the user has typed into.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn terminal_action(
    state: State<'_, AppState>,
    terminals: State<'_, TerminalRuntimes>,
    workspace: Option<String>,
    runtime: Option<String>,
    method: String,
    params: Value,
    typed: Option<bool>,
) -> Result<TerminalReply, String> {
    if !TERMINAL_METHODS.contains(&method.as_str()) {
        return Err(format!("{method} is not a terminal method"));
    }
    // Only a new shell has a successor: an existing one lives in its runtime.
    let new_shell_in = (runtime.is_none() && method == "startInspectorShellTask")
        .then(|| workspace.clone())
        .flatten();
    let handle = match (runtime, workspace) {
        (Some(handle), _) => handle,
        (None, Some(workspace)) => {
            let endpoint = serving(&state, &workspace)
                .await
                .ok_or_else(|| "no runtime serves this project".to_owned())?;
            terminals.pin(endpoint.port, &endpoint.token)
        }
        (None, None) => return Err("no runtime named".to_owned()),
    };
    let (port, token) = terminals
        .address(&handle)
        .ok_or_else(|| "the runtime of this shell is gone".to_owned())?;
    // Before the send, so a pool trim in between already sees it.
    if method == "writeInspectorShellTask" && typed == Some(true) {
        terminals.typed(&handle, &params);
    }
    // A closed tab lets go at once, whether or not the runtime still answers.
    if method == "killInspectorShellTask" {
        terminals.track(&handle, &method, &params, &Value::Null);
    }
    let request = IpcRequest {
        id: format!("tauri-terminal-{}", uuid::Uuid::new_v4()),
        method: method.clone(),
        params: Some(params.clone()),
        session_id: None,
    };
    let (handle, answer) = match new_shell_in {
        Some(workspace) => {
            let first = (handle, port, token);
            start_shell(&state, &terminals, &workspace, first, &request).await
        }
        None => (handle, post(port, &token, &request).await),
    };
    let envelope = answer?;
    if let Some(error) = envelope.error {
        return Err(error.message);
    }
    let result = envelope.result.unwrap_or(Value::Null);
    terminals.track(&handle, &method, &params, &result);
    Ok(TerminalReply {
        runtime: handle,
        result,
    })
}
