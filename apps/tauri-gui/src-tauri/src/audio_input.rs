//! The microphone on Linux, listed and captured by the shell through PipeWire instead of the
//! webview.
//!
//! WebKitGTK's capture into Web Audio (`createMediaStreamSource`) pads every late block with
//! silence and plays the audio on later: on WebKitGTK 2.52 with PipeWire a 1.8 s question came
//! out as 2.9 s with 1.2 s of inserted silence, and whisper misheard it every time. So on Linux
//! the shell records with PipeWire's own client (`pw-record`), already as 16 kHz mono float
//! (PipeWire resamples), and streams the samples to the renderer over an ordered `Channel` as
//! raw bytes; an empty message marks the end. The device list comes from the same daemon
//! (`pw-dump`), so a device is named the same way it is opened. Off Linux, or without PipeWire's
//! tools, both commands answer "none" and the renderer keeps the webview's capture.
//!
//! Threat class `desktop`: the renderer only names a device by an id this module listed; it is
//! checked against the daemon's current sources before it reaches `pw-record`.

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tokio::io::AsyncReadExt;
use tokio::process::{Child, ChildStdout, Command};

/// The rate the runtime's recognizer takes (`RECOGNITION_SAMPLE_RATE` in the renderer).
const CAPTURE_RATE: &str = "16000";

/// `pw-dump` answers from the local daemon in milliseconds; a hung daemon must not hold
/// "Speak" or "Dictate" waiting.
const PW_DUMP_TIMEOUT: Duration = Duration::from_secs(2);

/// A desktop's object dump is a few hundred KiB; anything beyond this is not one.
const MAX_DUMP_BYTES: usize = 16 * 1024 * 1024;

/// About 50 ms of 16 kHz float samples per message.
const READ_BYTES: usize = 3200;

/// One microphone the daemon offers: `id` is its `node.name`, `label` its description.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Microphone {
    pub id: String,
    pub label: String,
}

/// The audio sources in a `pw-dump` answer, in the daemon's order.
pub fn parse_microphones(dump: &str) -> Vec<Microphone> {
    let Ok(serde_json::Value::Array(objects)) = serde_json::from_str::<serde_json::Value>(dump)
    else {
        return Vec::new();
    };
    objects
        .iter()
        .filter_map(|object| object.get("info")?.get("props"))
        .filter(|props| props.get("media.class").and_then(|v| v.as_str()) == Some("Audio/Source"))
        .filter_map(|props| {
            let id = props.get("node.name")?.as_str()?.to_owned();
            let label = ["node.description", "node.nick"]
                .iter()
                .find_map(|key| props.get(*key)?.as_str().filter(|v| !v.is_empty()))
                .unwrap_or(&id)
                .to_owned();
            Some(Microphone { id, label })
        })
        .collect()
}

async fn dump() -> Option<String> {
    let mut command = Command::new("pw-dump");
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let output = tokio::time::timeout(PW_DUMP_TIMEOUT, command.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() || output.stdout.len() > MAX_DUMP_BYTES {
        return None;
    }
    String::from_utf8(output.stdout).ok()
}

/// The microphones PipeWire offers; `None` where the shell does not capture (the webview does).
#[tauri::command]
pub async fn microphone_list() -> Option<Vec<Microphone>> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    dump().await.map(|text| parse_microphones(&text))
}

fn running() -> &'static Mutex<HashMap<u32, Child>> {
    static RUNNING: OnceLock<Mutex<HashMap<u32, Child>>> = OnceLock::new();
    RUNNING.get_or_init(Default::default)
}

/// `pw-record`'s arguments: raw 16 kHz mono float on stdout, from `target` or the default source.
pub fn record_args(target: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> = [
        "--raw",
        "--rate",
        CAPTURE_RATE,
        "--channels",
        "1",
        "--format",
        "f32",
        "-P",
        "{ application.name = \"Mokun\" node.description = \"Mokun\" }",
    ]
    .iter()
    .map(|arg| (*arg).to_owned())
    .collect();
    if let Some(target) = target {
        args.push("--target".to_owned());
        args.push(target.to_owned());
    }
    args.push("-".to_owned());
    args
}

/// Whole float samples of `held`, and what is left of a sample cut between reads.
pub fn whole_samples(held: &[u8]) -> (&[u8], &[u8]) {
    held.split_at(held.len() - held.len() % 4)
}

async fn pump(mut stdout: ChildStdout, on_audio: Channel<InvokeResponseBody>) {
    let mut held: Vec<u8> = Vec::with_capacity(READ_BYTES + 4);
    let mut buffer = [0u8; READ_BYTES];
    loop {
        match stdout.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(read) => {
                held.extend_from_slice(&buffer[..read]);
                let (whole, rest) = whole_samples(&held);
                if whole.is_empty() {
                    continue;
                }
                if on_audio
                    .send(InvokeResponseBody::Raw(whole.to_vec()))
                    .is_err()
                {
                    break;
                }
                held = rest.to_vec();
            }
        }
    }
    let _ = on_audio.send(InvokeResponseBody::Raw(Vec::new()));
}

/// Starts capturing `device` (an id from `microphone_list`; none, or one no longer there = the
/// default source) and returns the capture's id for `microphone_stop`.
#[tauri::command]
pub async fn microphone_start(
    device: Option<String>,
    on_audio: Channel<InvokeResponseBody>,
) -> Result<u32, String> {
    if !cfg!(target_os = "linux") {
        return Err("the webview captures here".to_owned());
    }
    let target = match device {
        Some(id) => microphone_list()
            .await
            .unwrap_or_default()
            .into_iter()
            .find(|microphone| microphone.id == id)
            .map(|microphone| microphone.id),
        None => None,
    };
    let mut child = Command::new("pw-record")
        .args(record_args(target.as_deref()))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|error| error.to_string())?;
    let stdout = child.stdout.take().ok_or("no capture output")?;
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    running()
        .lock()
        .map_err(|_| "capture registry poisoned")?
        .insert(id, child);
    tauri::async_runtime::spawn(async move {
        pump(stdout, on_audio).await;
        if let Ok(mut map) = running().lock() {
            map.remove(&id);
        }
    });
    Ok(id)
}

/// Stops a capture; an id that already ended is fine.
#[tauri::command]
pub fn microphone_stop(id: u32) {
    let child = running().lock().ok().and_then(|mut map| map.remove(&id));
    if let Some(mut child) = child {
        let _ = child.start_kill();
    }
}
