//! Reading the runtime's pipes, and a bounded record of its latest stderr lines.
//!
//! A windowed release build has no console, so `eprintln!` output is lost;
//! these lines are what a failed start can show the user about why.

use std::collections::VecDeque;

use tokio::io::{AsyncBufRead, AsyncBufReadExt};

/// Hands every line of a pipe to `sink` until the pipe ends. Bytes that are not
/// UTF-8 (a native library, a localized system message) are replaced, never a
/// reason to stop: a pipe nobody reads breaks the runtime's later writes.
pub async fn drain_lossy_lines(mut pipe: impl AsyncBufRead + Unpin, mut sink: impl FnMut(&str)) {
    let mut bytes = Vec::new();
    while matches!(pipe.read_until(b'\n', &mut bytes).await, Ok(read) if read > 0) {
        let line = String::from_utf8_lossy(&bytes);
        sink(line.trim_end_matches(['\n', '\r']));
        bytes.clear();
    }
}

/// Lines kept for a startup failure: enough for an error plus its stack head.
/// @provenance design
pub const RECENT_STDERR_LINES: usize = 20;
/// Byte cap over the kept lines, so one runaway line cannot bloat the error.
/// @provenance cap
pub const RECENT_STDERR_MAX_BYTES: usize = 4 * 1024;

#[derive(Debug, Default)]
pub struct RecentStderr {
    lines: VecDeque<String>,
    bytes: usize,
}

impl RecentStderr {
    pub fn push(&mut self, line: &str) {
        let line = line.trim_end();
        if line.is_empty() {
            return;
        }
        let line = keep_start(line, RECENT_STDERR_MAX_BYTES);
        self.bytes += line.len();
        self.lines.push_back(line.to_owned());
        while self.lines.len() > RECENT_STDERR_LINES || self.bytes > RECENT_STDERR_MAX_BYTES {
            let Some(dropped) = self.lines.pop_front() else {
                break;
            };
            self.bytes -= dropped.len();
        }
    }

    pub fn text(&self) -> String {
        self.lines
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join("\n")
    }
}

/// The first `max` bytes of `line`, cut on a character boundary.
fn keep_start(line: &str, max: usize) -> &str {
    if line.len() <= max {
        return line;
    }
    let mut end = max;
    while !line.is_char_boundary(end) {
        end -= 1;
    }
    &line[..end]
}
