//! The speech plane's HTTP routes, forwarded for the webview (talk mode, read-aloud, dictation).
//!
//! Threat class `transport`: the webview cannot reach the runtime's HTTP port (CSP
//! `connect-src`, the private token lives here), so the shell opens
//! `GET /api/speech/stream/<streamId>` and hands the chunked body on, unparsed, over an
//! ordered `Channel` as raw bytes (an `ArrayBuffer` in the webview, no JSON number
//! array). Frame decoding is the renderer's (`application/speech/speech-frames.ts`).
//! `POST /api/speech/talk/<sessionId>/audio` takes microphone PCM as a raw invoke body.
//! Ids are validated for the runtime's id shape before they enter a URL; the renderer
//! never names a host, port or token. `POST /api/speech/dictate` takes one whole recording as a
//! raw invoke body and answers its text. Frame meaning, VAD and recognition stay the
//! runtime's.

use std::collections::HashMap;
use std::sync::{Arc, Mutex as StdMutex};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, InvokeBody, InvokeResponseBody, Request};
use tauri::State;
use tokio::sync::Notify;

use crate::runtime_connection::{validate_session_id, ConnectionError};
use crate::runtime_successor::{is_ending_envelope, once_more, Served, SUCCESSOR_WAIT};
use crate::AppState;

/// Largest microphone upload the runtime accepts per request (its own cap).
pub const MAX_AUDIO_REQUEST_BYTES: usize = 64 * 1024;

/// Largest recording the runtime transcribes in one dictation (its own cap, about 131 s).
pub const MAX_DICTATION_BYTES: usize = 4 * 1024 * 1024;

/// Transcribing a recording at its cap on a slow CPU is the longest wait; past this the call is
/// a failure rather than a spinner that never ends.
const DICTATION_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5 * 60);

/// Why a bridge call did not go through; serialized as `{ kind, … }` for the renderer.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SpeechBridgeFailure {
    /// The runtime answered with this HTTP status (404 unknown stream, 409 a reader is attached).
    Status { status: u16, message: String },
    /// The connection to the runtime broke or could not be made.
    Network { message: String },
    /// The request itself is malformed (id shape, audio size); nothing was sent.
    Invalid { message: String },
    /// The webview stopped listening; the stream was dropped.
    Closed,
}

/// How an opened stream ended without a failure.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SpeechStreamEnd {
    /// The runtime ended the body.
    Ended,
    /// The renderer cancelled it (`speech_stream_cancel`).
    Cancelled,
}

/// The runtime's answer to one microphone upload.
#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct TalkAudioAnswer {
    pub accepted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// What the runtime heard in one recording; `locale` is the spoken language it detected.
#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct DictationAnswer {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locale: Option<String>,
}

/// Streams the shell is reading right now, by stream id: one reader per stream (the runtime
/// answers 409 to a second), and the handle a cancel wakes.
#[derive(Default)]
pub struct SpeechStreams {
    open: StdMutex<HashMap<String, Arc<Notify>>>,
}

/// Removes its stream from the table when the reader returns, unless a newer reader replaced it.
pub(crate) struct OpenGuard<'a> {
    streams: &'a SpeechStreams,
    stream_id: String,
    cancel: Arc<Notify>,
}

impl Drop for OpenGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut open) = self.streams.open.lock() {
            if open
                .get(&self.stream_id)
                .is_some_and(|current| Arc::ptr_eq(current, &self.cancel))
            {
                open.remove(&self.stream_id);
            }
        }
    }
}

impl SpeechStreams {
    /// Registers a reader; one still registered under the id (a reconnect racing the old
    /// reader's exit) is cancelled and replaced.
    pub(crate) fn register(&self, stream_id: &str) -> OpenGuard<'_> {
        let cancel = Arc::new(Notify::new());
        if let Ok(mut open) = self.open.lock() {
            if let Some(previous) = open.insert(stream_id.to_owned(), cancel.clone()) {
                previous.notify_one();
            }
        }
        OpenGuard {
            streams: self,
            stream_id: stream_id.to_owned(),
            cancel,
        }
    }

    /// Wakes the reader of `stream_id`; true when there was one.
    pub fn cancel(&self, stream_id: &str) -> bool {
        let Ok(open) = self.open.lock() else {
            return false;
        };
        open.get(stream_id)
            .map(|notify| notify.notify_one())
            .is_some()
    }
}

fn invalid(message: &str) -> SpeechBridgeFailure {
    SpeechBridgeFailure::Invalid {
        message: message.to_owned(),
    }
}

fn network(error: impl std::fmt::Display) -> SpeechBridgeFailure {
    SpeechBridgeFailure::Network {
        message: error.to_string(),
    }
}

/// Ids enter a URL path: only the runtime's own id shape passes.
pub fn validate_id(id: &str) -> Result<(), SpeechBridgeFailure> {
    validate_session_id(id).map_err(|_| invalid("invalid id"))
}

pub fn stream_url(port: u16, stream_id: &str) -> String {
    format!("http://127.0.0.1:{port}/api/speech/stream/{stream_id}")
}

pub fn talk_audio_url(port: u16, session_id: &str) -> String {
    format!("http://127.0.0.1:{port}/api/speech/talk/{session_id}/audio")
}

pub fn dictate_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/api/speech/dictate")
}

/// s16le is two bytes a sample: an empty, odd or oversized upload is the caller's bug.
pub fn validate_pcm(bytes: &[u8]) -> Result<(), SpeechBridgeFailure> {
    if bytes.is_empty() || bytes.len() % 2 != 0 {
        return Err(invalid("audio must be whole 16-bit samples"));
    }
    if bytes.len() > MAX_AUDIO_REQUEST_BYTES {
        return Err(invalid("audio request too large"));
    }
    Ok(())
}

/// A recording is whole 16-bit samples within the runtime's dictation cap.
pub fn validate_recording(bytes: &[u8]) -> Result<(), SpeechBridgeFailure> {
    if bytes.is_empty() || bytes.len() % 2 != 0 {
        return Err(invalid("audio must be whole 16-bit samples"));
    }
    if bytes.len() > MAX_DICTATION_BYTES {
        return Err(invalid("recording too long"));
    }
    Ok(())
}

/// `200` carries `{ text, locale? }`; every other status (`409` with the runtime's reason in the
/// message, `413`, `500`) is a failure of the call.
pub fn read_dictation_answer(
    status: u16,
    body: &[u8],
) -> Result<DictationAnswer, SpeechBridgeFailure> {
    if status == 200 {
        if let Ok(answer) = serde_json::from_slice::<DictationAnswer>(body) {
            return Ok(answer);
        }
    }
    Err(SpeechBridgeFailure::Status {
        status,
        message: crate::runtime_connection::status_error_message(status, body),
    })
}

/// The runtime answers an upload `200` (taken) or `409` (not taken, with a reason) as
/// `{ accepted, reason? }`; any other status is a failure of the call.
pub fn read_audio_answer(status: u16, body: &[u8]) -> Result<TalkAudioAnswer, SpeechBridgeFailure> {
    if status == 200 || status == 409 {
        if let Ok(answer) = serde_json::from_slice::<TalkAudioAnswer>(body) {
            return Ok(answer);
        }
    }
    Err(SpeechBridgeFailure::Status {
        status,
        message: crate::runtime_connection::status_error_message(status, body),
    })
}

fn reason_of(error: ConnectionError) -> SpeechBridgeFailure {
    match error {
        ConnectionError::InvalidSessionId => invalid("invalid id"),
        other => network(other),
    }
}

/// Opens the stream and forwards its body to `on_bytes` until it ends, is cancelled, or the
/// webview goes away. Returns when the reader is done; the renderer retries on `Network` /
/// `Status 409` while the runtime still keeps a talk stream (its 20 s grace window).
#[tauri::command]
pub async fn speech_stream_open(
    state: State<'_, AppState>,
    streams: State<'_, SpeechStreams>,
    connection_id: String,
    stream_id: String,
    on_bytes: Channel<InvokeResponseBody>,
) -> Result<SpeechStreamEnd, SpeechBridgeFailure> {
    validate_id(&stream_id)?;
    let (port, token, client) = state
        .connections
        .route(&connection_id)
        .await
        .map_err(reason_of)?;
    let guard = streams.register(&stream_id);
    let response = tokio::select! {
        _ = guard.cancel.notified() => return Ok(SpeechStreamEnd::Cancelled),
        sent = client
            .get(stream_url(port, &stream_id))
            .header("X-Mokun-Token", token)
            .send() => sent.map_err(network)?,
    };
    if !response.status().is_success() {
        let status = response.status().as_u16();
        let body = response.bytes().await.unwrap_or_default();
        return Err(SpeechBridgeFailure::Status {
            status,
            message: crate::runtime_connection::status_error_message(status, &body),
        });
    }
    let mut body = response.bytes_stream();
    loop {
        tokio::select! {
            _ = guard.cancel.notified() => return Ok(SpeechStreamEnd::Cancelled),
            next = body.next() => match next {
                None => return Ok(SpeechStreamEnd::Ended),
                Some(Err(error)) => return Err(network(error)),
                Some(Ok(bytes)) => {
                    if on_bytes.send(InvokeResponseBody::Raw(bytes.to_vec())).is_err() {
                        return Err(SpeechBridgeFailure::Closed);
                    }
                }
            },
        }
    }
}

/// Drops the reader of a stream (read-aloud stops, talk mode ends); dropping the HTTP body
/// is how the runtime learns the client left.
#[tauri::command]
pub fn speech_stream_cancel(streams: State<'_, SpeechStreams>, stream_id: String) -> bool {
    streams.cancel(&stream_id)
}

/// One slice of microphone PCM (little-endian s16, mono, 16 kHz; the raw invoke body) for the
/// runtime's recognizer. `x-connection-id` and `x-session-id` ride as headers beside the body.
#[tauri::command]
pub async fn speech_talk_audio(
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<TalkAudioAnswer, SpeechBridgeFailure> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| invalid("missing header"))
    };
    let connection_id = header("x-connection-id")?;
    let session_id = header("x-session-id")?;
    validate_id(session_id)?;
    let InvokeBody::Raw(pcm) = request.body() else {
        return Err(invalid("audio must be a raw body"));
    };
    validate_pcm(pcm)?;
    let (port, token, client) = state
        .connections
        .route(connection_id)
        .await
        .map_err(reason_of)?;
    let response = client
        .post(talk_audio_url(port, session_id))
        .header("X-Mokun-Token", token)
        .header("Content-Type", "application/octet-stream")
        .body(pcm.clone())
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
        .map_err(network)?;
    let status = response.status().as_u16();
    let body = response.bytes().await.map_err(network)?;
    read_audio_answer(status, &body)
}

async fn send_recording(
    state: &AppState,
    connection_id: &str,
    pcm: &[u8],
) -> Result<(u16, Vec<u8>), SpeechBridgeFailure> {
    let (port, token, client) = state
        .connections
        .route(connection_id)
        .await
        .map_err(reason_of)?;
    let response = client
        .post(dictate_url(port))
        .header("X-Mokun-Token", token)
        .header("Content-Type", "application/octet-stream")
        .body(pcm.to_vec())
        .timeout(DICTATION_TIMEOUT)
        .send()
        .await
        .map_err(network)?;
    let status = response.status().as_u16();
    let body = response.bytes().await.map_err(network)?;
    Ok((status, body.to_vec()))
}

fn is_ending_body(body: &[u8]) -> bool {
    serde_json::from_slice(body).is_ok_and(|envelope| is_ending_envelope(&envelope))
}

/// One whole recording (little-endian s16, mono, 16 kHz; the raw invoke body) for the runtime to
/// transcribe. `x-connection-id` rides as a header beside the body.
#[tauri::command]
pub async fn speech_dictate(
    state: State<'_, AppState>,
    request: Request<'_>,
) -> Result<DictationAnswer, SpeechBridgeFailure> {
    let connection_id = request
        .headers()
        .get("x-connection-id")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| invalid("missing header"))?;
    let InvokeBody::Raw(pcm) = request.body() else {
        return Err(invalid("audio must be a raw body"));
    };
    validate_recording(pcm)?;
    let served = Served::of(&state, connection_id).await;
    let served = served.as_ref();
    let state = &*state;
    let (_, answer) = once_more(
        connection_id.to_owned(),
        |connection_id| async move { send_recording(state, &connection_id, pcm).await },
        |answer| matches!(answer, Ok((503, body)) if is_ending_body(body)),
        || async move { served?.successor(state).await },
        served.map_or(std::time::Duration::ZERO, |_| SUCCESSOR_WAIT),
    )
    .await;
    let (status, body) = answer?;
    read_dictation_answer(status, &body)
}
