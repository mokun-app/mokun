//! Authenticated HTTP + WebSocket transport to the loopback runtime.
//!
//! Rust owns connection identity, routes, envelopes, and the private token.
//! The frontend never sees a port, token, or arbitrary URL — it calls narrow
//! commands and receives an ordered event stream. Agent decisions stay in
//! `packages/runtime`; this module only moves bytes.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use tokio::sync::{oneshot, Mutex, Notify};
use tokio_tungstenite::tungstenite::{self, client::IntoClientRequest, Message};

/// Build the authenticated WebSocket upgrade request for the loopback runtime.
///
/// `into_client_request` adds the mandatory handshake headers
/// (`Sec-WebSocket-Key`, `Sec-WebSocket-Version`, `Connection`, `Upgrade`); a
/// raw `http::Request` omits them and the server rejects the handshake with
/// "missing/incorrect sec-websocket-key". The private token rides as a header.
/// Mirrors the runtime's `BROWSER_PANE_FRAME_WAIT_MAX_MS`.
pub const BROWSER_PANE_FRAME_WAIT_MAX_MS: u64 = 5_000;

pub(crate) fn build_websocket_request(
    port: u16,
    token: &str,
    ui_locale: Option<&str>,
    time_zone: Option<&str>,
) -> Result<tungstenite::http::Request<()>, ConnectionError> {
    let mut request = format!("ws://127.0.0.1:{port}/")
        .into_client_request()
        .map_err(|error| ConnectionError::WebSocket(error.to_string()))?;
    request.headers_mut().insert(
        "X-Mokun-Token",
        tungstenite::http::HeaderValue::from_str(token).map_err(|error| {
            ConnectionError::WebSocket(format!("invalid token header: {error}"))
        })?,
    );
    if let Some(value) = ui_locale_header(ui_locale)
        .and_then(|locale| tungstenite::http::HeaderValue::from_str(locale).ok())
    {
        request.headers_mut().insert(UI_LOCALE_HEADER, value);
    }
    if let Some(value) = crate::host_time_zone::time_zone_header(time_zone)
        .and_then(|zone| tungstenite::http::HeaderValue::from_str(zone).ok())
    {
        request
            .headers_mut()
            .insert(crate::host_time_zone::TIME_ZONE_HEADER, value);
    }
    Ok(request)
}

/// The client context every action request carries: the UI language and the zone schedules run in.
pub(crate) fn with_client_headers(
    post: reqwest::RequestBuilder,
    ui_locale: Option<&str>,
) -> reqwest::RequestBuilder {
    let post = match ui_locale_header(ui_locale) {
        Some(locale) => post.header(UI_LOCALE_HEADER, locale),
        None => post,
    };
    match crate::host_time_zone::current() {
        Some(zone) => post.header(crate::host_time_zone::TIME_ZONE_HEADER, zone),
        None => post,
    }
}

/// The UI language the frontend draws its own chrome in, sent on the upgrade
/// and on every action so the runtime resolves display text for it
/// (`contracts/ui-locale.json`). Absent → the runtime's base language.
pub const UI_LOCALE_HEADER: &str = "X-Mokun-Ui-Locale";

/// A well-formed BCP-47 tag (`de`, `zh-Hans`) or nothing — never a value that
/// could smuggle another header.
pub(crate) fn ui_locale_header(raw: Option<&str>) -> Option<&str> {
    let tag = raw?.trim();
    let well_formed = (2..=35).contains(&tag.len())
        && tag.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        && tag.chars().next().is_some_and(|c| c.is_ascii_alphabetic());
    well_formed.then_some(tag)
}

/// Existing IPC contract version (mirrors `IPC_PROTOCOL_VERSION`).
pub const IPC_PROTOCOL_VERSION: u32 = 1;
/// How long to wait for the attach snapshot after the socket opens.
pub const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(10);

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

/// One answer of the runtime's artifact route, whatever its status.
#[derive(Debug, Clone)]
pub struct ArtifactResponse {
    pub status: u16,
    pub content_type: String,
    /// The runtime's `Content-Security-Policy` (HTML pages carry the artifact viewer policy).
    pub csp: Option<String>,
    /// The runtime's report-only remark on a finished export (`X-Mokun-Export-Note`).
    pub export_note: Option<String>,
    pub body: Vec<u8>,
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
    #[error("invalid session id")]
    InvalidSessionId,
    #[error("the request was cancelled")]
    Cancelled,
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

/// Exactly one `/` joins the session id and the ref: the runtime rejects an
/// empty path segment. Each ref segment is percent-encoded.
pub(crate) fn artifact_url(
    port: u16,
    session_id: &str,
    relative_path: &str,
    query: &[(&str, String)],
) -> Result<reqwest::Url, ConnectionError> {
    let mut url = reqwest::Url::parse(&format!("http://127.0.0.1:{port}/api/artifacts"))
        .map_err(|error| ConnectionError::Http(error.to_string()))?;
    {
        let mut segments = url
            .path_segments_mut()
            .map_err(|_| ConnectionError::Http("invalid artifact url".into()))?;
        segments.push(session_id);
        segments.extend(relative_path.split('/'));
    }
    for (name, value) in query {
        url.query_pairs_mut().append_pair(name, value);
    }
    Ok(url)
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
struct HealthResponse {
    ok: bool,
    #[serde(rename = "buildHash")]
    build_hash: Option<String>,
    #[serde(rename = "protocolVersion")]
    protocol_version: Option<u32>,
}

/// Decode one wire frame into a validated stream event. Unknown event types
/// and payload-less state frames are ignored observably (never surfaced as a
/// transcript-clearing event).
pub fn decode_stream_event(
    connection_id: &str,
    delivery_index: u64,
    mut raw: serde_json::Value,
) -> Option<RuntimeStreamEvent> {
    let kind = raw.get("type")?.as_str()?.to_owned();
    let data = match kind.as_str() {
        "state" | "statePatch" => raw.get_mut("data")?.take(),
        "sessionListUpdated" | "runtimeError" => match raw.get_mut("data") {
            Some(data) => data.take(),
            None => raw,
        },
        _ => return None,
    };
    Some(RuntimeStreamEvent {
        connection_id: connection_id.to_owned(),
        delivery_index,
        kind,
        data,
    })
}

struct ConnectionHandle {
    port: u16,
    token: String,
    ui_locale: Option<String>,
    info: RuntimeConnectionInfo,
    stop_tx: Option<oneshot::Sender<()>>,
}

/// Owns native connections and credential-bearing handles.
pub struct ConnectionManager {
    client: reqwest::Client,
    connections: Mutex<HashMap<String, ConnectionHandle>>,
    /// Actions in flight by request id: a cancel drops the HTTP request, which the runtime reads as the caller
    /// giving up (its abort signal), so the action starts nothing new.
    in_flight: std::sync::Mutex<HashMap<String, Arc<Notify>>>,
}

#[cfg(test)]
impl ConnectionManager {
    /// Registers a connection to a local port without the event stream (tests of `execute`).
    pub(crate) async fn adopt_test_connection(&self, connection_id: &str, port: u16) {
        self.connections.lock().await.insert(
            connection_id.to_owned(),
            ConnectionHandle {
                port,
                token: "test-token".to_owned(),
                ui_locale: None,
                info: RuntimeConnectionInfo {
                    connection_id: connection_id.to_owned(),
                    runtime_instance_id: "rt-test".to_owned(),
                    build_hash: "test".to_owned(),
                    protocol_version: IPC_PROTOCOL_VERSION,
                    ownership: "owned".to_owned(),
                },
                stop_tx: None,
            },
        );
    }
}

impl Default for ConnectionManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ConnectionManager {
    pub fn new() -> Self {
        Self {
            // Loopback only: an inherited HTTP(S)_PROXY would route the
            // runtime's token through a proxy, or fail the health check.
            client: reqwest::Client::builder()
                .no_proxy()
                .build()
                .expect("reqwest client"),
            connections: Mutex::new(HashMap::new()),
            in_flight: std::sync::Mutex::new(HashMap::new()),
        }
    }

    /// Verify the runtime is alive and speaks our protocol version.
    pub async fn health(&self, port: u16, token: &str) -> Result<HealthOutcome, ConnectionError> {
        let response = self
            .client
            .get(format!("http://127.0.0.1:{port}/health"))
            .header("X-Mokun-Token", token)
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(|error| ConnectionError::Health(error.to_string()))?;
        if !response.status().is_success() {
            return Err(ConnectionError::Health(format!(
                "unexpected status {}",
                response.status()
            )));
        }
        let body: HealthResponse = response
            .json()
            .await
            .map_err(|error| ConnectionError::Health(error.to_string()))?;
        if !body.ok {
            return Err(ConnectionError::Health("runtime reported not ok".into()));
        }
        let protocol_version = body.protocol_version.unwrap_or(IPC_PROTOCOL_VERSION);
        if protocol_version != IPC_PROTOCOL_VERSION {
            return Err(ConnectionError::ProtocolMismatch {
                expected: IPC_PROTOCOL_VERSION,
                actual: protocol_version,
            });
        }
        Ok(HealthOutcome {
            build_hash: body.build_hash.unwrap_or_default(),
            protocol_version,
        })
    }

    /// Attach to the runtime: subscribe to the ordered event stream, wait for
    /// the initial snapshot barrier, and register the connection.
    pub async fn connect<F>(
        &self,
        port: u16,
        token: String,
        build_hash: String,
        ui_locale: Option<String>,
        on_event: F,
    ) -> Result<RuntimeConnectionInfo, ConnectionError>
    where
        F: Fn(RuntimeChannelMessage) -> bool + Send + Sync + 'static,
    {
        let connection_id = uuid::Uuid::new_v4().to_string();
        let (instance_tx, instance_rx) = oneshot::channel::<String>();
        let (stop_tx, stop_rx) = oneshot::channel::<()>();

        // A proper WebSocket upgrade request is required; see the builder note.
        let ui_locale = ui_locale_header(ui_locale.as_deref()).map(str::to_owned);
        let request = build_websocket_request(
            port,
            &token,
            ui_locale.as_deref(),
            crate::host_time_zone::current().as_deref(),
        )?;

        let task_connection_id = connection_id.clone();
        let on_event = Arc::new(on_event);
        tokio::spawn(async move {
            run_event_stream(request, task_connection_id, instance_tx, stop_rx, on_event).await;
        });

        let runtime_instance_id = tokio::time::timeout(SNAPSHOT_TIMEOUT, instance_rx)
            .await
            .map_err(|_| ConnectionError::SnapshotTimeout)?
            .map_err(|_| ConnectionError::SnapshotTimeout)?;

        let info = RuntimeConnectionInfo {
            connection_id: connection_id.clone(),
            runtime_instance_id,
            build_hash,
            protocol_version: IPC_PROTOCOL_VERSION,
            ownership: "owned".to_owned(),
        };
        self.connections.lock().await.insert(
            connection_id,
            ConnectionHandle {
                port,
                token,
                ui_locale,
                info: info.clone(),
                stop_tx: Some(stop_tx),
            },
        );
        Ok(info)
    }

    /// Forward one IPC request over HTTP and return the parsed envelope. `cancel_action` ends it early.
    pub async fn execute(
        &self,
        connection_id: &str,
        request: IpcRequest,
    ) -> Result<IpcResponse, ConnectionError> {
        let cancel = Arc::new(Notify::new());
        let id = request.id.clone();
        self.in_flight
            .lock()
            .expect("in-flight actions")
            .insert(id.clone(), cancel.clone());
        let answer = tokio::select! {
            answer = self.post_action(connection_id, request) => answer,
            () = cancel.notified() => Err(ConnectionError::Cancelled),
        };
        self.in_flight
            .lock()
            .expect("in-flight actions")
            .remove(&id);
        answer
    }

    /// Stop the action in flight under `request_id`; false when none is (it already answered).
    pub fn cancel_action(&self, request_id: &str) -> bool {
        let cancel = self
            .in_flight
            .lock()
            .expect("in-flight actions")
            .get(request_id)
            .cloned();
        cancel.map(|notify| notify.notify_one()).is_some()
    }

    async fn post_action(
        &self,
        connection_id: &str,
        request: IpcRequest,
    ) -> Result<IpcResponse, ConnectionError> {
        let (port, token, ui_locale) = {
            let connections = self.connections.lock().await;
            let handle = connections
                .get(connection_id)
                .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
            (handle.port, handle.token.clone(), handle.ui_locale.clone())
        };
        let post = with_client_headers(
            self.client
                .post(format!("http://127.0.0.1:{port}/api/action"))
                .header("X-Mokun-Token", token),
            ui_locale.as_deref(),
        );
        let response = post
            .json(&request)
            .timeout(Duration::from_secs(120))
            .send()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?;
        if !response.status().is_success() {
            let status = response.status().as_u16();
            let body = response.bytes().await.unwrap_or_default();
            return Err(ConnectionError::Http(status_error_message(status, &body)));
        }
        response
            .json()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))
    }

    /// Fetch a session-scoped artifact through the runtime's artifact service.
    /// The runtime remains the authorization and path-validation owner.
    /// `export` asks the runtime for a download (`?export=pdf|png|html|zip|…`,
    /// runtime `ipc/artifact-export-route.ts`) instead of the file itself;
    /// `options` are a recording's length, frame rate and device view.
    pub async fn fetch_artifact(
        &self,
        connection_id: &str,
        session_id: &str,
        relative_path: &str,
        export: Option<&str>,
        options: &crate::artifact_preview::ExportOptions,
    ) -> Result<(String, Vec<u8>), ConnectionError> {
        let answer = self
            .fetch_artifact_answer(connection_id, session_id, relative_path, export, options)
            .await?;
        Ok((answer.content_type, answer.body))
    }

    /// [`Self::fetch_artifact`] with the whole answer, for an export that
    /// reports back what the runtime said about it.
    pub async fn fetch_artifact_answer(
        &self,
        connection_id: &str,
        session_id: &str,
        relative_path: &str,
        export: Option<&str>,
        options: &crate::artifact_preview::ExportOptions,
    ) -> Result<ArtifactResponse, ConnectionError> {
        let mut query: Vec<(&str, String)> = Vec::new();
        if let Some(format) = export {
            query.push(("export", format.to_owned()));
            if let Some(seconds) = options.duration {
                query.push(("duration", seconds.to_string()));
            }
            if let Some(fps) = options.fps {
                query.push(("fps", fps.to_string()));
            }
            if let Some(device) = options.device.as_deref() {
                query.push(("device", device.to_owned()));
            }
        }
        // An export renders in Chromium first (PDF of a long deck); a video
        // films the page frame by frame (up to 120 s) and then encodes it.
        let timeout_secs = match export {
            Some(format) if crate::artifact_preview::is_video_export(format) => 600,
            Some(_) => 180,
            None => 60,
        };
        let response = self
            .artifact_response(
                connection_id,
                session_id,
                relative_path,
                &query,
                timeout_secs,
            )
            .await?;
        if !(200..300).contains(&response.status) {
            return Err(ConnectionError::Http(format!(
                "artifact request failed with status {}",
                response.status
            )));
        }
        Ok(response)
    }

    /// `GET /api/artifacts/<session>/<ref>?<query>` with the private token,
    /// answered whatever its status (the design preview scheme forwards a
    /// refusal as such). The runtime owns authorization and path validation.
    pub async fn artifact_response(
        &self,
        connection_id: &str,
        session_id: &str,
        relative_path: &str,
        query: &[(&str, String)],
        timeout_secs: u64,
    ) -> Result<ArtifactResponse, ConnectionError> {
        validate_session_id(session_id)?;
        let (port, token) = {
            let connections = self.connections.lock().await;
            let handle = connections
                .get(connection_id)
                .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
            (handle.port, handle.token.clone())
        };
        let url = artifact_url(port, session_id, relative_path, query)?;
        let response = self
            .client
            .get(url)
            .header("X-Mokun-Token", token)
            .timeout(Duration::from_secs(timeout_secs))
            .send()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?;
        let header = |name: reqwest::header::HeaderName| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
                .map(str::to_owned)
        };
        let status = response.status().as_u16();
        let content_type = header(reqwest::header::CONTENT_TYPE).unwrap_or_default();
        let csp = header(reqwest::header::CONTENT_SECURITY_POLICY);
        let export_note = header(reqwest::header::HeaderName::from_static(
            "x-mokun-export-note",
        ));
        let body = response
            .bytes()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?
            .to_vec();
        Ok(ArtifactResponse {
            status,
            content_type,
            csp,
            export_note,
            body,
        })
    }

    /// The runtime's diagnostics bundle (`GET /api/diagnostics/export`, runtime
    /// `ipc/diagnostics-route.ts`): the zip bytes and the file name it chose.
    pub async fn fetch_diagnostics_zip(
        &self,
        connection_id: &str,
    ) -> Result<(String, Vec<u8>), ConnectionError> {
        let (port, token) = {
            let connections = self.connections.lock().await;
            let handle = connections
                .get(connection_id)
                .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
            (handle.port, handle.token.clone())
        };
        let response = self
            .client
            .get(format!("http://127.0.0.1:{port}/api/diagnostics/export"))
            .header("X-Mokun-Token", token)
            .timeout(Duration::from_secs(60))
            .send()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?;
        if !response.status().is_success() {
            return Err(ConnectionError::Http(format!(
                "diagnostics export failed with status {}",
                response.status().as_u16()
            )));
        }
        let name = response
            .headers()
            .get(reqwest::header::CONTENT_DISPOSITION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split("filename=\"").nth(1))
            .and_then(|rest| rest.split('"').next())
            .filter(|name| {
                name.starts_with("mokun-diagnostics-")
                    && name.ends_with(".zip")
                    && !name.contains(['/', '\\'])
            })
            .unwrap_or("mokun-diagnostics.zip")
            .to_owned();
        let body = response
            .bytes()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?
            .to_vec();
        Ok((name, body))
    }

    /// One answer of the browser pane's frame long poll
    /// (`GET /api/browser-pane/frame`, runtime `ipc/browser-pane-frame-route.ts`):
    /// the raw body — a length-prefixed JSON head plus the image bytes —
    /// forwarded unparsed. The runtime owns session scoping; `wait_ms` is
    /// capped like the runtime caps it.
    pub async fn fetch_browser_pane_frame(
        &self,
        connection_id: &str,
        session_id: &str,
        after_seq: u64,
        wait_ms: u64,
    ) -> Result<Vec<u8>, ConnectionError> {
        validate_session_id(session_id)?;
        let (port, token) = {
            let connections = self.connections.lock().await;
            let handle = connections
                .get(connection_id)
                .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
            (handle.port, handle.token.clone())
        };
        let wait_ms = wait_ms.min(BROWSER_PANE_FRAME_WAIT_MAX_MS);
        let mut url =
            reqwest::Url::parse(&format!("http://127.0.0.1:{port}/api/browser-pane/frame"))
                .map_err(|error| ConnectionError::Http(error.to_string()))?;
        url.query_pairs_mut()
            .append_pair("sessionId", session_id)
            .append_pair("afterSeq", &after_seq.to_string())
            .append_pair("waitMs", &wait_ms.to_string());
        let response = self
            .client
            .get(url)
            .header("X-Mokun-Token", token)
            .timeout(Duration::from_millis(wait_ms + 10_000))
            .send()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?;
        if !response.status().is_success() {
            return Err(ConnectionError::Http(format!(
                "browser frame request failed with status {}",
                response.status()
            )));
        }
        Ok(response
            .bytes()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?
            .to_vec())
    }

    /// Port, private token and the shared HTTP client of a connection, for the shell's own
    /// streaming routes (`speech_bridge`): the token is used here and never handed on.
    pub(crate) async fn route(
        &self,
        connection_id: &str,
    ) -> Result<(u16, String, reqwest::Client), ConnectionError> {
        let connections = self.connections.lock().await;
        let handle = connections
            .get(connection_id)
            .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
        Ok((handle.port, handle.token.clone(), self.client.clone()))
    }

    pub async fn disconnect(&self, connection_id: &str) -> Result<(), ConnectionError> {
        let mut connections = self.connections.lock().await;
        let mut handle = connections
            .remove(connection_id)
            .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
        if let Some(stop) = handle.stop_tx.take() {
            let _ = stop.send(());
        }
        Ok(())
    }

    /// Stop every native stream before replacing or stopping the owned runtime.
    /// The application has one active lifecycle, so retaining old credential
    /// handles here would allow stale sockets to outlive a workspace switch.
    pub async fn disconnect_all(&self) {
        let handles = {
            let mut connections = self.connections.lock().await;
            connections
                .drain()
                .map(|(_, handle)| handle)
                .collect::<Vec<_>>()
        };
        for mut handle in handles {
            if let Some(stop) = handle.stop_tx.take() {
                let _ = stop.send(());
            }
        }
    }

    /// Ids of the live connections (native callers that need "this app's runtime").
    pub async fn connection_ids(&self) -> Vec<String> {
        self.connections.lock().await.keys().cloned().collect()
    }

    pub async fn info(&self, connection_id: &str) -> Option<RuntimeConnectionInfo> {
        self.connections
            .lock()
            .await
            .get(connection_id)
            .map(|handle| handle.info.clone())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HealthOutcome {
    pub build_hash: String,
    pub protocol_version: u32,
}

async fn run_event_stream<F>(
    request: tungstenite::http::Request<()>,
    connection_id: String,
    instance_tx: oneshot::Sender<String>,
    mut stop_rx: oneshot::Receiver<()>,
    on_event: Arc<F>,
) where
    F: Fn(RuntimeChannelMessage) -> bool + Send + Sync + 'static,
{
    let mut instance_tx = Some(instance_tx);
    let (mut socket, _response) = match tokio_tungstenite::connect_async(request).await {
        Ok(pair) => pair,
        Err(error) => {
            eprintln!("[runtime-connection] websocket connect failed: {error}");
            let _ = on_event(RuntimeChannelMessage::loss(
                &connection_id,
                RuntimeTransportLossReason::SocketClosed,
                Some(error.to_string()),
            ));
            return;
        }
    };

    let mut delivery_index = 0u64;
    let mut snapshot_seen = false;
    loop {
        let incoming = tokio::select! {
            _ = &mut stop_rx => break,
            message = socket.next() => message,
        };
        let message = match incoming {
            Some(Ok(message)) => message,
            Some(Err(error)) => {
                let _ = on_event(RuntimeChannelMessage::loss(
                    &connection_id,
                    RuntimeTransportLossReason::SocketClosed,
                    Some(error.to_string()),
                ));
                break;
            }
            None => {
                let _ = on_event(RuntimeChannelMessage::loss(
                    &connection_id,
                    RuntimeTransportLossReason::RuntimeExit,
                    None,
                ));
                break;
            }
        };
        match message {
            Message::Text(text) => {
                let raw = match serde_json::from_str::<serde_json::Value>(text.as_str()) {
                    Ok(raw) => raw,
                    Err(error) => {
                        let _ = on_event(RuntimeChannelMessage::loss(
                            &connection_id,
                            RuntimeTransportLossReason::DecodeError,
                            Some(error.to_string()),
                        ));
                        break;
                    }
                };
                let kind = raw
                    .get("type")
                    .and_then(serde_json::Value::as_str)
                    .map(str::to_owned);
                let kind = kind.as_deref();
                if !snapshot_seen && kind != Some("state") {
                    if matches!(
                        kind,
                        Some("statePatch" | "sessionListUpdated" | "runtimeError")
                    ) {
                        let _ = on_event(RuntimeChannelMessage::loss(
                            &connection_id,
                            RuntimeTransportLossReason::SnapshotInvalid,
                            Some("initial state was not the first stream event".to_owned()),
                        ));
                        break;
                    }
                    continue;
                }
                if !snapshot_seen {
                    let valid_snapshot = raw
                        .get("data")
                        .and_then(serde_json::Value::as_object)
                        .and_then(|data| data.get("runtimeInstanceId"))
                        .and_then(serde_json::Value::as_str)
                        .is_some_and(|instance| !instance.is_empty());
                    if !valid_snapshot {
                        let _ = on_event(RuntimeChannelMessage::loss(
                            &connection_id,
                            RuntimeTransportLossReason::SnapshotInvalid,
                            Some("state payload did not contain runtimeInstanceId".to_owned()),
                        ));
                        break;
                    }
                    snapshot_seen = true;
                    if let Some(tx) = instance_tx.take() {
                        let instance = raw["data"]["runtimeInstanceId"]
                            .as_str()
                            .expect("validated runtime instance id")
                            .to_owned();
                        let _ = tx.send(instance);
                    }
                }
                if let Some(event) = decode_stream_event(&connection_id, delivery_index, raw) {
                    delivery_index += 1;
                    if !on_event(RuntimeChannelMessage::event(event)) {
                        let _ = on_event(RuntimeChannelMessage::loss(
                            &connection_id,
                            RuntimeTransportLossReason::QueueOverflow,
                            Some("native channel rejected an event".to_owned()),
                        ));
                        break;
                    }
                } else if kind == Some("state") || kind == Some("statePatch") {
                    let _ = on_event(RuntimeChannelMessage::loss(
                        &connection_id,
                        RuntimeTransportLossReason::DecodeError,
                        Some("required stream frame was malformed".to_owned()),
                    ));
                    break;
                }
            }
            Message::Ping(payload) => {
                let _ = socket.send(Message::Pong(payload)).await;
            }
            Message::Close(_) => {
                let _ = on_event(RuntimeChannelMessage::loss(
                    &connection_id,
                    RuntimeTransportLossReason::SocketClosed,
                    None,
                ));
                break;
            }
            _ => {}
        }
    }
}
