//! A runtime that is shutting down refuses a request as `runtime_ending` and runs
//! nothing of it. For the requests the shell makes itself, this waits for the
//! runtime that takes over and sends once more. The renderer's own requests are
//! retried by the renderer, never here as well.

use std::future::Future;
use std::time::Duration;

use serde_json::Value;

use crate::app_state::AppState;
use crate::runtime_connection::{ConnectionError, ConnectionManager, IpcRequest, IpcResponse};

const ENDING: &str = "runtime_ending";

/// How long a request waits for the successor: the old process's exit, the
/// renderer noticing it and a fresh runtime's start.
/// @provenance design
pub(crate) const SUCCESSOR_WAIT: Duration = Duration::from_secs(30);
/// @provenance design: a local look at managed state.
const POLL: Duration = Duration::from_millis(250);

pub(crate) fn is_ending_reason(reason: Option<&str>) -> bool {
    reason == Some(ENDING)
}

/// Whether a response body is the refusal of an ending runtime.
pub(crate) fn is_ending_envelope(envelope: &Value) -> bool {
    is_ending_reason(envelope["error"]["reason"].as_str())
}

/// Sends to `target`; a refusal as ending waits at most `wait` for `successor`
/// and sends once more, to it. Without one the refusal is the answer. Returns
/// the target that gave the answer. The caller holds no lock: `successor` takes
/// and drops its own.
pub(crate) async fn once_more<T, R, S, SF, N, NF>(
    target: T,
    send: S,
    ending: impl Fn(&R) -> bool,
    successor: N,
    wait: Duration,
) -> (T, R)
where
    T: Clone,
    S: Fn(T) -> SF,
    SF: Future<Output = R>,
    N: Fn() -> NF,
    NF: Future<Output = Option<T>>,
{
    let answer = send(target.clone()).await;
    if !ending(&answer) {
        return (target, answer);
    }
    let found = tokio::time::timeout(wait, async {
        loop {
            if let Some(next) = successor().await {
                break next;
            }
            tokio::time::sleep(POLL).await;
        }
    })
    .await;
    match found {
        Ok(next) => {
            let again = send(next.clone()).await;
            (next, again)
        }
        Err(_) => (target, answer),
    }
}

/// What a connection served before its runtime refused: the front runtime's
/// workspace and surface, and the runtime instance. A successor serves the
/// same workspace and surface as another instance.
pub(crate) struct Served {
    front: (String, String),
    instance: String,
}

impl Served {
    /// `None` when there is nothing to succeed (no front runtime, or one is being started).
    pub(crate) async fn of(state: &AppState, connection_id: &str) -> Option<Self> {
        let front = state
            .runtime
            .try_lock()
            .ok()?
            .as_ref()
            .map(|owned| (owned.workspace.clone(), owned.surface.clone()))?;
        let instance = state
            .connections
            .info(connection_id)
            .await?
            .runtime_instance_id;
        Some(Self { front, instance })
    }

    /// The connection to the successor, once the renderer has made it.
    pub(crate) async fn successor(&self, state: &AppState) -> Option<String> {
        let serves_same =
            state.runtime.lock().await.as_ref().is_some_and(|owned| {
                owned.workspace == self.front.0 && owned.surface == self.front.1
            });
        if !serves_same {
            return None;
        }
        for connection_id in state.connections.connection_ids().await {
            let info = state.connections.info(&connection_id).await;
            if info.is_some_and(|info| info.runtime_instance_id != self.instance) {
                return Some(connection_id);
            }
        }
        None
    }
}

fn refused_as_ending(answer: &Result<IpcResponse, ConnectionError>) -> bool {
    matches!(
        answer,
        Err(ConnectionError::Refused { error, .. }) if is_ending_reason(error.reason.as_deref())
    )
}

/// `ConnectionManager::execute` for a request of the shell's own. `connection_id`
/// becomes the successor's when that one answered, so a following step goes there.
pub(crate) async fn execute_on<N, NF>(
    connections: &ConnectionManager,
    connection_id: &mut String,
    request: IpcRequest,
    successor: N,
    wait: Duration,
) -> Result<IpcResponse, ConnectionError>
where
    N: Fn() -> NF,
    NF: Future<Output = Option<String>>,
{
    let request = &request;
    let send = |id: String| async move { connections.execute(&id, request.clone()).await };
    let (answered_by, answer) = once_more(
        connection_id.clone(),
        send,
        refused_as_ending,
        successor,
        wait,
    )
    .await;
    *connection_id = answered_by;
    answer
}

/// [`execute_on`] with the front runtime's successor.
pub(crate) async fn execute(
    state: &AppState,
    connection_id: &mut String,
    request: IpcRequest,
) -> Result<IpcResponse, ConnectionError> {
    let served = Served::of(state, connection_id).await;
    let served = served.as_ref();
    let successor = || async move { served?.successor(state).await };
    let wait = match served {
        Some(_) => SUCCESSOR_WAIT,
        None => Duration::ZERO,
    };
    execute_on(&state.connections, connection_id, request, successor, wait).await
}
