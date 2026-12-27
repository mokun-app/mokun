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
/// How long a disconnect waits for the runtime to answer the close frame.
/// @provenance design A loopback round trip; a runtime that stalls longer is not waited for.
const CLOSE_TIMEOUT: Duration = Duration::from_millis(500);

#[path = "runtime_wire.rs"]
mod wire;
pub use wire::*;

#[path = "runtime_artifacts.rs"]
mod artifacts;
pub use artifacts::{ArtifactResponse, RECORDING_WAIT, RENDER_JOB_DEADLINE};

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
    stream: Option<EventStream>,
}

/// The task holding one socket; dropping `stop` asks it to close.
struct EventStream {
    stop: oneshot::Sender<()>,
    task: tokio::task::JoinHandle<()>,
}

impl ConnectionHandle {
    /// Closes the socket and waits until the runtime has answered the close, so
    /// it no longer counts this client when the call returns.
    async fn close(self) {
        if let Some(stream) = self.stream {
            let _ = stream.stop.send(());
            let _ = stream.task.await;
        }
    }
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
    pub(crate) async fn set_test_locale(&self, connection_id: &str, locale: &str) {
        if let Some(handle) = self.connections.lock().await.get_mut(connection_id) {
            handle.ui_locale = Some(locale.to_owned());
        }
    }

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
                stream: None,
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
        ownership: &str,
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
        let task = tokio::spawn(async move {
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
            ownership: ownership.to_owned(),
        };
        self.connections.lock().await.insert(
            connection_id,
            ConnectionHandle {
                port,
                token,
                ui_locale,
                info: info.clone(),
                stream: Some(EventStream {
                    stop: stop_tx,
                    task,
                }),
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
        let (port, token, ui_locale) = self.client_context(connection_id).await?;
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
            let text = status_error_message(status, &body);
            return Err(match refusal_of(&body) {
                Some(error) => ConnectionError::Refused { text, error },
                None => ConnectionError::Http(text),
            });
        }
        response
            .json()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))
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

    /// Port, private token and UI language of a connection, for the requests the shell sends itself.
    pub(crate) async fn client_context(
        &self,
        connection_id: &str,
    ) -> Result<(u16, String, Option<String>), ConnectionError> {
        let connections = self.connections.lock().await;
        let handle = connections
            .get(connection_id)
            .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
        Ok((handle.port, handle.token.clone(), handle.ui_locale.clone()))
    }

    /// The shared loopback client (no proxy) every runtime request goes through.
    pub(crate) fn http(&self) -> &reqwest::Client {
        &self.client
    }

    pub async fn disconnect(&self, connection_id: &str) -> Result<(), ConnectionError> {
        let handle = self
            .connections
            .lock()
            .await
            .remove(connection_id)
            .ok_or_else(|| ConnectionError::NotFound(connection_id.to_owned()))?;
        handle.close().await;
        Ok(())
    }

    /// Stop every native stream before replacing or stopping the owned runtime.
    /// The application has one active lifecycle, so retaining old credential
    /// handles here would allow stale sockets to outlive a workspace switch.
    pub async fn disconnect_all(&self) {
        let handles: Vec<ConnectionHandle> = self
            .connections
            .lock()
            .await
            .drain()
            .map(|(_, handle)| handle)
            .collect();
        futures_util::future::join_all(handles.into_iter().map(ConnectionHandle::close)).await;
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
                    let Some(instance) = snapshot_instance(&raw) else {
                        let _ = on_event(RuntimeChannelMessage::loss(
                            &connection_id,
                            RuntimeTransportLossReason::SnapshotInvalid,
                            Some("state payload did not contain runtimeInstanceId".to_owned()),
                        ));
                        break;
                    };
                    snapshot_seen = true;
                    if let Some(tx) = instance_tx.take() {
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
    close_socket(socket).await;
}

fn snapshot_instance(state_frame: &serde_json::Value) -> Option<String> {
    let instance = state_frame
        .get("data")?
        .get("runtimeInstanceId")?
        .as_str()?;
    (!instance.is_empty()).then(|| instance.to_owned())
}

/// Sends the close frame and reads up to the runtime's answer: from then on the
/// runtime no longer counts this socket as a client.
async fn close_socket<S>(mut socket: tokio_tungstenite::WebSocketStream<S>)
where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    let _ = tokio::time::timeout(CLOSE_TIMEOUT, async {
        if socket.close(None).await.is_ok() {
            while let Some(Ok(_)) = socket.next().await {}
        }
    })
    .await;
}
