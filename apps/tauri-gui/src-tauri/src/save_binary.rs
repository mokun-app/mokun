//! Native save dialog + write for binary exports (a diagram's PNG), the
//! counterpart of `save_text_file`: the destination is authored by the user in
//! the OS dialog, so no grant plane is needed and the renderer never learns the
//! resolved path. Bytes arrive as a JSON byte array, bounded at the boundary.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// Largest payload one save accepts: far above any diagram or chart image, low
/// enough that a hostile renderer cannot make the shell buffer gigabytes.
pub const MAX_SAVE_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBinaryOptions {
    pub title: Option<String>,
    pub default_filename: Option<String>,
    pub extensions: Option<Vec<String>>,
}

pub(crate) fn validate_payload(bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("nothing to save".to_owned());
    }
    if bytes.len() > MAX_SAVE_BYTES {
        return Err(format!(
            "file is too large to save ({} bytes, limit {MAX_SAVE_BYTES})",
            bytes.len()
        ));
    }
    Ok(())
}

pub(crate) fn write_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|error| format!("could not save the file: {error}"))
}

#[tauri::command]
pub async fn save_binary_file(
    app: AppHandle,
    options: Option<SaveBinaryOptions>,
    bytes: Vec<u8>,
) -> Result<Option<String>, String> {
    validate_payload(&bytes)?;
    let options = options.unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(title) = options.title.as_deref() {
        builder = builder.set_title(title);
    }
    if let Some(filename) = options.default_filename.as_deref() {
        builder = builder.set_file_name(filename);
    }
    if let Some(extensions) = options
        .extensions
        .as_ref()
        .filter(|items| !items.is_empty())
    {
        let refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter("Supported files", &refs);
    }
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        // User cancelled — no write, no error.
        return Ok(None);
    };
    let saved = path.to_string_lossy().into_owned();
    tauri::async_runtime::spawn_blocking(move || write_file(&path, &bytes))
        .await
        .map_err(|error| format!("background task failed: {error}"))??;
    Ok(Some(saved))
}
