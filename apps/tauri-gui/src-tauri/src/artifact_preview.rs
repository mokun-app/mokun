//! Artifact preview resources: ref validation, export names and a bounded
//! native registry of fetched bytes (images, text, the inspector's source).
//!
//! The runtime's session-scoped artifact service owns authorization and path
//! validation; this module is defense in depth. A live HTML page never comes
//! through here: it runs in the Design preview's frame on the `mokun-design:`
//! scheme (`design_preview.rs`), behind the runtime route's own CSP.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

/// Mirrors the runtime's `MAX_ARTIFACT_FILE_BYTES`.
pub const MAX_PREVIEW_BYTES: usize = 10 * 1024 * 1024;
/// Bounded registry; oldest entry is evicted past this.
pub const MAX_PREVIEW_ENTRIES: usize = 8;

/// Top-level ref roots the runtime's `GET /api/artifacts/<sid>/<ref>` serves:
/// the chat session's own folders plus the project library.
const REF_ROOTS: [&str; 4] = ["artifacts", "skill_output", "uploads", "library"];

/// First segment of a ref naming a file outside the chat's own folders:
/// `@fs/<absolute path>` (a working-folder file). The runtime's preview gate
/// decides whether the chat may see it.
const FS_AREA: &str = "@fs";

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum PreviewError {
    #[error("artifact path must be a chat file ref or an absolute @fs/ path")]
    PathRejected,
    #[error("artifact is too large to preview")]
    TooLarge,
    #[error("preview handle not found")]
    NotFound,
}

/// Export formats the runtime renders (`contracts/artifact-export-formats.json`):
/// stills, recordings of the page's animation and its soundtrack.
pub const EXPORT_FORMATS: [&str; 10] = [
    "pdf",
    "png",
    "html",
    "zip",
    "pptx",
    "pptx_image",
    "mp4",
    "gif",
    "webm",
    "wav",
];

/// Video exports record the page in real time before encoding.
pub fn is_video_export(format: &str) -> bool {
    matches!(format, "mp4" | "gif" | "webm")
}

/// Recording length the runtime accepts (`duration`, seconds).
pub const EXPORT_DURATION_RANGE: std::ops::RangeInclusive<u32> = 1..=120;

/// Reject a recording length outside [`EXPORT_DURATION_RANGE`]; `None` lets
/// the runtime pick (the page's `data-duration` or its animation length).
pub fn validate_export_duration(duration: Option<u32>) -> Result<Option<u32>, String> {
    match duration {
        Some(seconds) if !EXPORT_DURATION_RANGE.contains(&seconds) => {
            Err("export duration must be 1–120 seconds".to_owned())
        }
        other => Ok(other),
    }
}

/// Recording frame rate the runtime accepts (`fps`).
pub const EXPORT_FPS_RANGE: std::ops::RangeInclusive<u32> = 1..=60;

/// Device views a recording can be filmed in (runtime `DESIGN_DEVICES`).
pub const EXPORT_DEVICES: [&str; 4] = ["fit", "phone", "tablet", "desktop"];

/// What a recording asks beyond its format; each absent value is the runtime's own choice.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExportOptions {
    pub duration: Option<u32>,
    pub fps: Option<u32>,
    pub device: Option<String>,
}

impl ExportOptions {
    /// Reject a length, frame rate or device the runtime would not take.
    pub fn validated(self) -> Result<Self, String> {
        validate_export_duration(self.duration)?;
        if let Some(fps) = self.fps {
            if !EXPORT_FPS_RANGE.contains(&fps) {
                return Err("export frame rate must be 1–60".to_owned());
            }
        }
        if let Some(device) = self.device.as_deref() {
            if !EXPORT_DEVICES.contains(&device) {
                return Err("unsupported export device".to_owned());
            }
        }
        Ok(self)
    }
}

/// Save-dialog default name for an HTML artifact export (`deck.html` + pdf →
/// `deck.pdf`); None for a non-HTML ref or an unknown format.
pub fn export_file_name(relative_path: &str, format: &str) -> Option<String> {
    if !EXPORT_FORMATS.contains(&format) {
        return None;
    }
    let name = relative_path.rsplit('/').next().unwrap_or_default();
    let lower = name.to_ascii_lowercase();
    let stem_len = if lower.ends_with(".html") {
        name.len() - 5
    } else if lower.ends_with(".htm") {
        name.len() - 4
    } else {
        return None;
    };
    let stem = &name[..stem_len];
    // A deck of pictures is a PowerPoint file too.
    let extension = if format == "pptx_image" {
        "pptx"
    } else {
        format
    };
    (!stem.is_empty()).then(|| format!("{stem}.{extension}"))
}

/// Reject traversal, absolute paths, and roots outside the chat file refs.
pub fn validate_relative_path(relative_path: &str) -> Result<(), PreviewError> {
    if relative_path.is_empty()
        || relative_path.starts_with('/')
        || relative_path.contains('\\')
        || relative_path.contains('\0')
    {
        return Err(PreviewError::PathRejected);
    }
    let mut segments = relative_path.split('/');
    let top = segments.next().unwrap_or_default();
    // A ref names a file below its root, never the root folder itself.
    if !REF_ROOTS.contains(&top) || segments.next().is_none() {
        return Err(PreviewError::PathRejected);
    }
    if relative_path
        .split('/')
        .any(|segment| segment.is_empty() || segment == "." || segment == "..")
    {
        return Err(PreviewError::PathRejected);
    }
    Ok(())
}

/// A ref the runtime's artifact route takes: a chat file ref, or
/// `@fs/<absolute path>` (`C:` first on Windows) with real name segments only.
/// Structure only; whether the chat may read the file is the runtime's call.
pub fn validate_ref(reference: &str) -> Result<(), PreviewError> {
    if reference.split('/').next() != Some(FS_AREA) {
        return validate_relative_path(reference);
    }
    if reference.contains('\\') || reference.contains('\0') {
        return Err(PreviewError::PathRejected);
    }
    let path: Vec<&str> = reference.split('/').skip(1).collect();
    let is_drive = |segment: &str| {
        let bytes = segment.as_bytes();
        bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
    };
    if path.is_empty()
        || path
            .iter()
            .any(|segment| segment.is_empty() || *segment == "." || *segment == "..")
        || (is_drive(path[0]) && path.len() < 2)
    {
        return Err(PreviewError::PathRejected);
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PreviewKind {
    Image,
    Pdf,
    Text,
    Html,
    Unsupported,
}

pub fn classify_mime(mime_type: &str) -> PreviewKind {
    let mime = mime_type
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    match mime.as_str() {
        "image/svg+xml" => PreviewKind::Html,
        "application/pdf" => PreviewKind::Pdf,
        "text/html" | "text/htm" => PreviewKind::Html,
        "application/json" | "text/csv" => PreviewKind::Text,
        value if value.starts_with("image/") => PreviewKind::Image,
        value if value.starts_with("text/") => PreviewKind::Text,
        _ => PreviewKind::Unsupported,
    }
}

fn extension_of(relative_path: &str) -> String {
    relative_path
        .rsplit('.')
        .next()
        .filter(|extension| *extension != relative_path)
        .unwrap_or_default()
        .to_ascii_lowercase()
}

fn extension_mime(relative_path: &str) -> Option<&'static str> {
    Some(match extension_of(relative_path).as_str() {
        "html" | "htm" => "text/html",
        "svg" => "image/svg+xml",
        "json" => "application/json",
        "md" | "markdown" => "text/markdown",
        "txt" => "text/plain",
        "csv" => "text/csv",
        "css" => "text/css",
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return None,
    })
}

/// Resolve the MIME type to use, preferring the server-provided one and
/// falling back to the path extension.
pub fn resolve_mime(server_mime: &str, relative_path: &str) -> String {
    let normalized = server_mime.split(';').next().unwrap_or_default().trim();
    if !normalized.is_empty() && normalized != "application/octet-stream" {
        return normalized.to_owned();
    }
    extension_mime(relative_path)
        .unwrap_or("application/octet-stream")
        .to_owned()
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewHandle {
    pub preview_id: String,
    pub session_id: String,
    pub relative_path: String,
    pub mime_type: String,
    pub kind: PreviewKind,
    pub byte_length: usize,
}

struct PreviewEntry {
    handle: PreviewHandle,
    bytes: Arc<Vec<u8>>,
}

pub struct PreviewRegistry {
    entries: Mutex<HashMap<String, PreviewEntry>>,
    order: Mutex<Vec<String>>,
}

impl Default for PreviewRegistry {
    fn default() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
            order: Mutex::new(Vec::new()),
        }
    }
}

impl PreviewRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(
        &self,
        session_id: &str,
        relative_path: &str,
        mime_type: &str,
        bytes: Vec<u8>,
    ) -> Result<PreviewHandle, PreviewError> {
        validate_ref(relative_path)?;
        if bytes.len() > MAX_PREVIEW_BYTES {
            return Err(PreviewError::TooLarge);
        }
        let resolved_mime = resolve_mime(mime_type, relative_path);
        let handle = PreviewHandle {
            preview_id: uuid::Uuid::new_v4().to_string(),
            session_id: session_id.to_owned(),
            relative_path: relative_path.to_owned(),
            mime_type: resolved_mime.clone(),
            kind: classify_mime(&resolved_mime),
            byte_length: bytes.len(),
        };
        let id = handle.preview_id.clone();
        self.entries.lock().expect("preview lock").insert(
            id.clone(),
            PreviewEntry {
                handle: handle.clone(),
                bytes: Arc::new(bytes),
            },
        );
        let mut order = self.order.lock().expect("preview order lock");
        order.push(id.clone());
        while order.len() > MAX_PREVIEW_ENTRIES {
            let evicted = order.remove(0);
            self.entries.lock().expect("preview lock").remove(&evicted);
        }
        Ok(handle)
    }

    pub fn handle(&self, preview_id: &str) -> Option<PreviewHandle> {
        self.entries
            .lock()
            .expect("preview lock")
            .get(preview_id)
            .map(|entry| entry.handle.clone())
    }

    /// Shared, so the registry lock is held for a refcount bump, not a copy.
    pub fn bytes(&self, preview_id: &str) -> Option<Arc<Vec<u8>>> {
        self.entries
            .lock()
            .expect("preview lock")
            .get(preview_id)
            .map(|entry| Arc::clone(&entry.bytes))
    }

    pub fn close(&self, preview_id: &str) -> bool {
        let removed = self
            .entries
            .lock()
            .expect("preview lock")
            .remove(preview_id)
            .is_some();
        self.order
            .lock()
            .expect("preview order lock")
            .retain(|id| id != preview_id);
        removed
    }
}
