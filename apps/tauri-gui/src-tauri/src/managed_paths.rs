//! Displayed paths, opened, copied or streamed only inside the managed roots.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::app_state::AppState;
use crate::{file_open, indexed_roots, media_stream, recent_workspaces};

/// Open or reveal a displayed deliverable/upload/workspace path in the OS.
/// Displayed paths are backend data, not authority: the canonicalized path
/// must resolve inside the app's managed roots (Mokun data dir, the owned
/// workspace, a working folder the user picked this session) or a folder the
/// live runtime's document index keeps searchable, asked natively
/// (`indexed_roots`), or the command fails closed (`resolve_managed_path`).
/// What "open" then does is decided from the file itself (`file_open`).
#[tauri::command]
pub(crate) async fn open_managed_path(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    reveal: Option<bool>,
) -> Result<(), String> {
    let reveal = reveal.unwrap_or(false);
    let resolved = match ensure_managed_path(&state, &path).await {
        Ok(resolved) => resolved,
        Err(refused) if reveal => {
            let kept = indexed_roots::fetch_kept_copies(&state.connections).await;
            recent_workspaces::resolve_managed_path(Path::new(&path), &kept).ok_or(refused)?
        }
        Err(refused) => return Err(refused),
    };
    // The checked canonical path goes to the opener, minus the Windows
    // `\\?\` verbatim prefix that Explorer's `/select` mishandles.
    let target = recent_workspaces::opener_path(&resolved);
    if reveal {
        file_open::show_in_folder(&app, &target)
    } else {
        file_open::open(&app, &target)
    }
}

/// Native save dialog + copy of a displayed deliverable (Swift
/// `ChatCreatedFileActions.download`). The source passes the same managed-root
/// check as `open_managed_path`; the destination is user-authored in the
/// dialog, so the renderer never learns it.
#[tauri::command]
pub(crate) async fn save_managed_file_copy(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    default_filename: Option<String>,
) -> Result<Option<String>, String> {
    if !ensure_managed_path(&state, &path).await?.is_file() {
        return Err("only files can be saved".to_owned());
    }
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    let mut builder = app.dialog().file();
    if let Some(filename) = default_filename.as_deref() {
        builder = builder.set_file_name(filename);
    }
    builder.save_file(move |selected| {
        let resolved = selected.and_then(|file| file.into_path().ok());
        let _ = tx.send(resolved);
    });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(destination) = selected else {
        // User cancelled — no write, no error.
        return Ok(None);
    };
    // The dialog can stay open for minutes: check the source again and copy
    // the canonical path that passed, not the string from before the dialog.
    let source = ensure_managed_path(&state, &path).await?;
    if !source.is_file() {
        return Err("only files can be saved".to_owned());
    }
    let saved = destination.to_string_lossy().into_owned();
    tauri::async_runtime::spawn_blocking(move || std::fs::copy(&source, &destination))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
        .map_err(|error| format!("could not save the file: {error}"))?;
    Ok(Some(saved))
}

/// Stage a recording for the Canvas player (see `media_stream`): a Canvas
/// audio / video format inside the managed roots; answers its token URL.
#[tauri::command]
pub(crate) async fn stage_media_stream(
    state: State<'_, AppState>,
    streams: State<'_, media_stream::MediaStreams>,
    path: String,
) -> Result<String, String> {
    if media_stream::media_mime(Path::new(&path)).is_none() {
        return Err("only recordings stream".to_owned());
    }
    let resolved = ensure_managed_path(&state, &path).await?;
    let token = streams.stage(resolved)?;
    Ok(media_stream::stream_url(&token))
}

#[tauri::command]
pub(crate) fn release_media_stream(streams: State<'_, media_stream::MediaStreams>, url: String) {
    if let Some(token) = media_stream::token_from_path(&url) {
        streams.release(token);
    }
}

/// Displayed paths are backend data, not authority: `path` must exist and
/// resolve inside the managed roots or a folder the runtime's index keeps
/// searchable (see `open_managed_path`). Returns the canonical path that was
/// checked; callers act on it, never on the original string.
pub(crate) async fn ensure_managed_path(
    state: &State<'_, AppState>,
    path: &str,
) -> Result<PathBuf, String> {
    let candidate = PathBuf::from(path);
    if !candidate.is_absolute() || !candidate.exists() {
        return Err("path is unavailable".to_owned());
    }
    let roots = state.managed_roots()?;
    if let Some(resolved) = recent_workspaces::resolve_managed_path(&candidate, &roots) {
        return Ok(resolved);
    }
    let indexed = indexed_roots::fetch_index_roots(&state.connections).await;
    recent_workspaces::resolve_managed_path(&candidate, &indexed)
        .ok_or_else(|| "path is outside the app's managed roots".to_owned())
}
