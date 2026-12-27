//! The shapes that cross the native transport: the IPC envelope, the connection
//! facts the renderer reads, the channel frames and the transport's errors.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IpcRequest {
    pub id: String,
    pub method: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<serde_json::Value>,
    /// The chat the action is for (runtime default: the focused one). The
    /// renderer's envelope builder sets it for session-scoped methods only;
    /// it is forwarded verbatim, never chosen here.
    #[serde(rename = "sessionId", default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IpcError {
    pub code: i64,
    pub message: String,
    /// The runtime's machine-readable cause (`session_not_open`, `unknown_action`), passed through.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IpcResponse {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<IpcError>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeConnectionInfo {
    pub connection_id: String,
    pub runtime_instance_id: String,
    pub build_hash: String,
    pub protocol_version: u32,
    pub ownership: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStreamEvent {
    pub connection_id: String,
    pub delivery_index: u64,
    pub kind: String,
    pub data: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RuntimeTransportLossReason {
    SocketClosed,
    DecodeError,
    RuntimeExit,
    QueueOverflow,
    SnapshotInvalid,
    SnapshotTimeout,
    RuntimeInstanceChanged,
    ConnectionError,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeTransportLoss {
    pub connection_id: String,
    pub reason: RuntimeTransportLossReason,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

/// One native channel frame. Event identity is serialized as received; the
/// renderer never derives either field from mutable connection state.
/// `rename_all_fields` keeps frame field names camelCase to match the
/// frontend transport contract (`connectionId` / `deliveryIndex`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum RuntimeChannelMessage {
    Event {
        connection_id: String,
        delivery_index: u64,
        kind: String,
        data: serde_json::Value,
    },
    Loss {
        connection_id: String,
        reason: RuntimeTransportLossReason,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        detail: Option<String>,
    },
}

impl RuntimeChannelMessage {
    pub(crate) fn event(event: RuntimeStreamEvent) -> Self {
        Self::Event {
            connection_id: event.connection_id,
            delivery_index: event.delivery_index,
            kind: event.kind,
            data: event.data,
        }
    }

    pub(crate) fn loss(
        connection_id: &str,
        reason: RuntimeTransportLossReason,
        detail: Option<String>,
    ) -> Self {
        Self::Loss {
            connection_id: connection_id.to_owned(),
            reason,
            detail,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ConnectionError {
    #[error("connection not found: {0}")]
    NotFound(String),
    #[error("health check failed: {0}")]
    Health(String),
    #[error("protocol mismatch: expected {expected}, got {actual}")]
    ProtocolMismatch { expected: u32, actual: u32 },
    #[error("websocket error: {0}")]
    WebSocket(String),
    #[error("runtime state snapshot was not received before the timeout")]
    SnapshotTimeout,
    #[error("runtime stream became invalid: {0}")]
    SnapshotInvalid(String),
    #[error("http error: {0}")]
    Http(String),
    /// The runtime answered the action with an error of its own.
    #[error("http error: {text}")]
    Refused { text: String, error: IpcError },
    #[error("invalid session id")]
    InvalidSessionId,
    #[error("the request was cancelled")]
    Cancelled,
}

/// The error object of a refused action's body, when the runtime sent one.
pub(super) fn refusal_of(body: &[u8]) -> Option<IpcError> {
    let value: serde_json::Value = serde_json::from_slice(body).ok()?;
    serde_json::from_value(value.get("error")?.clone()).ok()
}

/// A refusal as the envelope the renderer reads (`error.reason` included); any other failure stays one.
pub(crate) fn refusal_envelope(
    request_id: &str,
    answer: Result<IpcResponse, ConnectionError>,
) -> Result<IpcResponse, ConnectionError> {
    match answer {
        Err(ConnectionError::Refused { error, .. }) => Ok(IpcResponse {
            id: request_id.to_owned(),
            result: None,
            error: Some(error),
        }),
        other => other,
    }
}

/// The runtime answers failures as `{"error":{"code","message"}}` (or a bare
/// `{"error":"text"}`); surface that text instead of only the status code.
pub(crate) fn status_error_message(status: u16, body: &[u8]) -> String {
    let body = &body[..body.len().min(64 * 1024)];
    let message = serde_json::from_slice::<serde_json::Value>(body)
        .ok()
        .and_then(|value| match value.get("error")? {
            serde_json::Value::String(text) => Some(text.clone()),
            error => error.get("message")?.as_str().map(str::to_owned),
        })
        .filter(|text| !text.trim().is_empty());
    match message {
        Some(text) => format!("{text} (status {status})"),
        None => format!("unexpected status {status}"),
    }
}

/// Session ids are interpolated into runtime URLs; accept only the runtime's
/// own id shape (`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`).
pub(crate) fn validate_session_id(id: &str) -> Result<(), ConnectionError> {
    let mut chars = id.chars();
    let shape_ok = chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && id.len() <= 128
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    shape_ok
        .then_some(())
        .ok_or(ConnectionError::InvalidSessionId)
}

#[derive(Debug, Deserialize)]
pub(super) struct HealthResponse {
    pub(super) ok: bool,
    #[serde(rename = "buildHash")]
    pub(super) build_hash: Option<String>,
    #[serde(rename = "protocolVersion")]
    pub(super) protocol_version: Option<u32>,
}
