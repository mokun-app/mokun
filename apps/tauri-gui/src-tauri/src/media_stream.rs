//! Recordings for the Canvas media view (`mokun-media:`).
//!
//! The JSON preview bridge (10 MiB, whole files) cannot carry a video; this
//! scheme answers byte ranges from disk so the player can stream and seek.
//! The renderer first stages a recording (`stage_media_stream`: a Canvas
//! audio / video format, the same managed-root check as `open_managed_path`)
//! and gets an unguessable token URL — `mokun-media://localhost/<token>`
//! (Windows: `http://mokun-media.localhost/<token>`). The scheme serves only
//! staged tokens, only to the main webview (any other webview is refused), at
//! most `MAX_RANGE_BYTES` per response. An HTML frame inside the main webview
//! cannot name a file: it never learns a token.

use std::collections::VecDeque;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// URI scheme the main webview loads recordings from.
pub const MEDIA_SCHEME: &str = "mokun-media";
/// Largest body one response carries; players ask for the next range.
pub const MAX_RANGE_BYTES: u64 = 4 * 1024 * 1024;
/// Recordings staged at once (one per mounted player; older ones are evicted).
pub const MAX_STAGED_STREAMS: usize = 8;

#[derive(Default)]
pub struct MediaStreams {
    entries: Mutex<VecDeque<(String, PathBuf)>>,
}

impl MediaStreams {
    /// Stage an already-validated recording; the token names it from now on.
    pub fn stage(&self, path: PathBuf) -> Result<String, String> {
        let token = uuid::Uuid::new_v4().simple().to_string();
        let mut entries = self
            .entries
            .lock()
            .map_err(|_| "media store poisoned".to_owned())?;
        entries.push_back((token.clone(), path));
        while entries.len() > MAX_STAGED_STREAMS {
            entries.pop_front();
        }
        Ok(token)
    }

    pub fn path(&self, token: &str) -> Option<PathBuf> {
        let entries = self.entries.lock().ok()?;
        entries
            .iter()
            .find(|(candidate, _)| candidate == token)
            .map(|(_, path)| path.clone())
    }

    pub fn release(&self, token: &str) {
        if let Ok(mut entries) = self.entries.lock() {
            entries.retain(|(candidate, _)| candidate != token);
        }
    }
}

/// `mokun-media://localhost/<token>`, or the Windows form of the scheme.
pub fn stream_url(token: &str) -> String {
    if cfg!(windows) {
        format!("http://{MEDIA_SCHEME}.localhost/{token}")
    } else {
        format!("{MEDIA_SCHEME}://localhost/{token}")
    }
}

/// The token a stream URL (or its path) names (`/<32 hex>`), else None.
pub fn token_from_path(path: &str) -> Option<&str> {
    let token = path.rsplit('/').next()?;
    (token.len() == 32 && token.bytes().all(|byte| byte.is_ascii_hexdigit())).then_some(token)
}

/// MIME of a Canvas recording (`contracts/canvas-renderers.json` audio + video).
pub fn media_mime(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "mp4" => "video/mp4",
        "m4v" => "video/x-m4v",
        "mov" => "video/quicktime",
        _ => return None,
    })
}

/// Inclusive byte range to answer for a `Range` header on a file of `len`
/// bytes, capped at `MAX_RANGE_BYTES`. None: the range cannot be satisfied.
pub fn byte_range(header: Option<&str>, len: u64) -> Option<(u64, u64)> {
    if len == 0 {
        return None;
    }
    let (start, end) = match header.and_then(|value| value.trim().strip_prefix("bytes=")) {
        None => (0, len - 1),
        Some(spec) => {
            let spec = spec.split(',').next()?.trim();
            let (from, to) = spec.split_once('-')?;
            if from.is_empty() {
                // Suffix range: the last N bytes.
                let suffix: u64 = to.parse().ok()?;
                if suffix == 0 {
                    return None;
                }
                (len.saturating_sub(suffix), len - 1)
            } else {
                let start: u64 = from.parse().ok()?;
                let end = if to.is_empty() {
                    len - 1
                } else {
                    to.parse::<u64>().ok()?.min(len - 1)
                };
                (start, end)
            }
        }
    };
    if start > end || start >= len {
        return None;
    }
    Some((start, end.min(start + MAX_RANGE_BYTES - 1)))
}

/// Bytes `start..=end` of the file.
pub fn read_range(path: &Path, start: u64, end: u64) -> std::io::Result<Vec<u8>> {
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = vec![0u8; (end - start + 1) as usize];
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}
