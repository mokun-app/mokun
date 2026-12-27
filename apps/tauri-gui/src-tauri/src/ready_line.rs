//! Bounded UTF-8 ready-line parser for the sidecar startup handshake.
//!
//! The CLI (`packages/host/src/gui-server.ts`) emits exactly one JSON line on
//! stdout: `{ port, pid, token, buildHash }`, or `{ refused: { code, incumbent } }`
//! when a runtime already serves the folder; diagnostics go to stderr. This
//! parser fails closed on overflow, timeout, early EOF, or invalid JSON and
//! never returns a partial payload. The token is forwarded to the native
//! connection owner and never serialized into the webview.

use std::time::{Duration, Instant};

/// Maximum bytes buffered before failing closed (startup DoS bound).
pub const READY_LINE_MAX_BYTES: usize = 64 * 1024;
/// Longest a still-living runtime may take to print its ready line. A packaged
/// Windows runtime is a multi-GiB tree that Defender scans on first load and
/// whose compile cache is cold after an install, so its start is bounded only
/// by the disk; a hung one must still end.
/// @provenance cap A cold slow-disk boot finishes within minutes; beyond five a runtime is hung.
pub const READY_LINE_CAP: Duration = Duration::from_secs(300);
/// Interval at which a runtime that is still booting is reported in the log.
/// @provenance design Short enough that a slow boot shows in `runtime.log` long before the cap.
pub const SLOW_START_MARK: Duration = Duration::from_secs(30);

/// What the startup wait does next, given how long the child has been booting.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartWait {
    /// Keep waiting for at most this long, then report the slow start.
    Wait(Duration),
    /// The cap passed: give up on the child.
    GiveUp,
}

/// A child that is still alive is still booting: the only reasons to stop
/// waiting are its exit (seen on the pipe) and [`READY_LINE_CAP`].
pub fn start_wait(elapsed: Duration) -> StartWait {
    if elapsed >= READY_LINE_CAP {
        return StartWait::GiveUp;
    }
    let marks_passed = elapsed.as_secs() / SLOW_START_MARK.as_secs();
    let next_mark = SLOW_START_MARK * (marks_passed as u32 + 1);
    StartWait::Wait(next_mark.min(READY_LINE_CAP) - elapsed)
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct RuntimeStartupPayload {
    pub port: u16,
    pub pid: u32,
    #[serde(rename = "token")]
    pub token: String,
    #[serde(rename = "buildHash")]
    pub build_hash: String,
}

/// Why a start was refused (the CLI's `RefusalCode`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RefusalCode {
    AlreadyRunning,
    /// Another boot of the folder is still under way.
    Starting,
}

/// The runtime that serves the folder, as the refused start saw its lease. The
/// token stays in the lease.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Incumbent {
    pub pid: u32,
    pub port: u16,
    pub instance_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal {
    pub code: RefusalCode,
    pub incumbent: Option<Incumbent>,
}

/// What a start says on stdout.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadyLine {
    Ready(RuntimeStartupPayload),
    Refused(Refusal),
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ReadyLineError {
    #[error("ready line exceeded {READY_LINE_MAX_BYTES} bytes")]
    Overflow,
    #[error("ready line timed out")]
    Timeout,
    #[error("stream ended before a complete ready line")]
    Eof,
    #[error("ready line is not valid JSON")]
    InvalidJson,
    #[error("ready line missing or invalid port/pid/token/buildHash")]
    MissingFields,
}

fn non_empty_string(value: &serde_json::Value, key: &str) -> Option<String> {
    value
        .get(key)?
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn parse_refusal(refused: &serde_json::Value) -> Result<Refusal, ReadyLineError> {
    let code = match refused.get("code").and_then(serde_json::Value::as_str) {
        Some("runtime_already_running") => RefusalCode::AlreadyRunning,
        Some("runtime_starting") => RefusalCode::Starting,
        _ => return Err(ReadyLineError::MissingFields),
    };
    let incumbent = refused.get("incumbent").and_then(|incumbent| {
        let number = |key: &str| incumbent.get(key).and_then(serde_json::Value::as_u64);
        Some(Incumbent {
            pid: u32::try_from(number("pid")?).ok()?,
            port: u16::try_from(number("port")?).ok()?,
            instance_id: non_empty_string(incumbent, "instanceId"),
        })
    });
    Ok(Refusal { code, incumbent })
}

pub fn parse_ready_line(line: &str) -> Result<ReadyLine, ReadyLineError> {
    let value: serde_json::Value =
        serde_json::from_str(line).map_err(|_| ReadyLineError::InvalidJson)?;
    if let Some(refused) = value.get("refused") {
        return parse_refusal(refused).map(ReadyLine::Refused);
    }

    let port = value
        .get("port")
        .and_then(serde_json::Value::as_u64)
        .filter(|p| (1..=65535).contains(p))
        .ok_or(ReadyLineError::MissingFields)? as u16;
    let pid = value
        .get("pid")
        .and_then(serde_json::Value::as_u64)
        .filter(|p| *p >= 1)
        .ok_or(ReadyLineError::MissingFields)? as u32;
    let token = non_empty_string(&value, "token").ok_or(ReadyLineError::MissingFields)?;
    let build_hash = non_empty_string(&value, "buildHash").ok_or(ReadyLineError::MissingFields)?;

    Ok(ReadyLine::Ready(RuntimeStartupPayload {
        port,
        pid,
        token,
        build_hash,
    }))
}

/// Incremental parser for fragmented stdout reads. Call [`push`] per chunk;
/// it returns the parsed line on the first complete one.
#[derive(Debug)]
pub struct ReadyLineBuffer {
    buffer: String,
    byte_len: usize,
    started_at: Instant,
}

impl Default for ReadyLineBuffer {
    fn default() -> Self {
        Self::new()
    }
}

impl ReadyLineBuffer {
    pub fn new() -> Self {
        Self {
            buffer: String::new(),
            byte_len: 0,
            started_at: Instant::now(),
        }
    }

    pub fn with_start(started_at: Instant) -> Self {
        Self {
            buffer: String::new(),
            byte_len: 0,
            started_at,
        }
    }

    pub fn push(&mut self, chunk: &str, now: Instant) -> Result<Option<ReadyLine>, ReadyLineError> {
        self.byte_len += chunk.len();
        if self.byte_len > READY_LINE_MAX_BYTES {
            return Err(ReadyLineError::Overflow);
        }
        if now.duration_since(self.started_at) > READY_LINE_CAP {
            return Err(ReadyLineError::Timeout);
        }
        self.buffer.push_str(chunk);
        let Some(newline) = self.buffer.find('\n') else {
            return Ok(None);
        };
        let line = self.buffer[..newline].trim().to_owned();
        self.buffer = self.buffer[newline + 1..].to_owned();
        if line.is_empty() {
            return Ok(None);
        }
        parse_ready_line(&line).map(Some)
    }

    pub fn eof_error(&self) -> ReadyLineError {
        ReadyLineError::Eof
    }
}
