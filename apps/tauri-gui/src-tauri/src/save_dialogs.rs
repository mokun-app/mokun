//! Native save dialogs for content the renderer hands over.

use std::path::PathBuf;

use serde::Deserialize;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

use crate::pdf_export;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTextOptions {
    pub title: Option<String>,
    pub default_filename: Option<String>,
    pub extensions: Option<Vec<String>>,
}

/// Native save dialog + write for transcript exports. The destination is
/// authored by the user in the OS dialog, so no grant plane is needed — the
/// renderer never learns the resolved path.
#[tauri::command]
pub(crate) async fn save_text_file(
    app: AppHandle,
    options: Option<SaveTextOptions>,
    content: String,
) -> Result<Option<String>, String> {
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
    tauri::async_runtime::spawn_blocking(move || std::fs::write(&path, content.as_bytes()))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
        .map_err(|error| format!("could not save the file: {error}"))?;
    Ok(Some(saved))
}

/// Native save dialog + HTML→PDF write (Swift `ChatExporter.exportPDF` parity).
/// The destination is user-authored; the renderer never learns the path.
#[tauri::command]
pub(crate) async fn save_pdf_file(
    app: AppHandle,
    options: Option<SaveTextOptions>,
    html: String,
) -> Result<Option<String>, String> {
    let options = options.unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(title) = options.title.as_deref() {
        builder = builder.set_title(title);
    }
    if let Some(filename) = options.default_filename.as_deref() {
        builder = builder.set_file_name(filename);
    }
    builder = builder.add_filter("PDF", &["pdf"]);
    builder.save_file(move |path| {
        let resolved = path.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(path) = selected else {
        return Ok(None);
    };
    let saved = path.to_string_lossy().into_owned();
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::write(&path, pdf_export::html_to_pdf(&html))
    })
    .await
    .map_err(|error| format!("background task failed: {error}"))?
    .map_err(|error| format!("could not save the PDF: {error}"))?;
    Ok(Some(saved))
}
