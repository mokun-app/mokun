//! Read-only access to the licence texts staged beside the runtime
//! (`LICENSE`, `THIRD_PARTY_NOTICES`). The generated list is several megabytes,
//! so the renderer never receives it whole: the text is cut into line-aligned
//! chunks, one chunk per call, and searched here. Rust owns the file access.

use std::path::Path;
use std::sync::{Arc, OnceLock};

use serde::Serialize;
use tauri::AppHandle;

use crate::sidecar::{SidecarEnv, SidecarPaths};

/// Names the bundlers stage into the runtime folder
/// (`scripts/bundle-runtime.sh`, `scripts/stage-backend-bundle.mjs`).
pub const STAGED_FILES: [&str; 2] = ["LICENSE", "THIRD_PARTY_NOTICES"];

/// Chunk size: a page the webview lays out in a few milliseconds.
const CHUNK_BYTES: usize = 48 * 1024;
/// Hits one search returns; more would only be scrolled past.
const MAX_HITS: usize = 200;
/// Longest preview line of a hit, in characters.
const PREVIEW_CHARS: usize = 160;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LicensesInfo {
    pub available: bool,
    pub chunks: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LicenseHit {
    pub chunk: usize,
    pub preview: String,
}

/// Joined text of every staged file that exists; None when none does.
pub(crate) fn read_staged(bundle_root: &Path) -> Option<String> {
    let parts: Vec<String> = STAGED_FILES
        .iter()
        .filter_map(|name| std::fs::read(bundle_root.join(name)).ok())
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .collect();
    (!parts.is_empty()).then(|| parts.join("\n\n"))
}

/// Cuts `text` at line ends into pieces of about `max_bytes`; a single line
/// longer than that stays whole. Joining the chunks restores the text.
pub(crate) fn chunk_text(text: &str, max_bytes: usize) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    for line in text.split_inclusive('\n') {
        if !current.is_empty() && current.len() + line.len() > max_bytes {
            chunks.push(std::mem::take(&mut current));
        }
        current.push_str(line);
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    chunks
}

/// Lines containing `query` (case-insensitive), in order, one hit per line.
pub(crate) fn search_chunks(chunks: &[String], query: &str, max_hits: usize) -> Vec<LicenseHit> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return Vec::new();
    }
    let mut hits = Vec::new();
    for (chunk, text) in chunks.iter().enumerate() {
        for line in text.lines() {
            if line.to_lowercase().contains(&needle) {
                hits.push(LicenseHit {
                    chunk,
                    preview: line.trim().chars().take(PREVIEW_CHARS).collect(),
                });
                if hits.len() >= max_hits {
                    return hits;
                }
            }
        }
    }
    hits
}

static CHUNKS: OnceLock<Arc<Vec<String>>> = OnceLock::new();

fn chunks_for(app: &AppHandle) -> Result<Arc<Vec<String>>, String> {
    if let Some(chunks) = CHUNKS.get() {
        return Ok(chunks.clone());
    }
    let resource_dir = crate::install_layout::resource_dir(app)
        .map_err(|error| format!("resource directory unavailable: {error}"))?;
    let root = SidecarPaths::bundle_root_for(&resource_dir, &SidecarEnv::from_process());
    let chunks = read_staged(&root)
        .map(|text| chunk_text(&text, CHUNK_BYTES))
        .unwrap_or_default();
    Ok(CHUNKS.get_or_init(|| Arc::new(chunks)).clone())
}

#[tauri::command]
pub async fn open_source_licenses_info(app: AppHandle) -> Result<LicensesInfo, String> {
    let chunks = tauri::async_runtime::spawn_blocking(move || chunks_for(&app))
        .await
        .map_err(|error| error.to_string())??;
    Ok(LicensesInfo {
        available: !chunks.is_empty(),
        chunks: chunks.len(),
    })
}

#[tauri::command]
pub async fn open_source_licenses_chunk(app: AppHandle, index: usize) -> Result<String, String> {
    let chunks = tauri::async_runtime::spawn_blocking(move || chunks_for(&app))
        .await
        .map_err(|error| error.to_string())??;
    chunks
        .get(index)
        .cloned()
        .ok_or_else(|| "no such page of the license list".to_owned())
}

#[tauri::command]
pub async fn open_source_licenses_search(
    app: AppHandle,
    query: String,
) -> Result<Vec<LicenseHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let chunks = chunks_for(&app)?;
        Ok(search_chunks(&chunks, &query, MAX_HITS))
    })
    .await
    .map_err(|error| error.to_string())?
}
