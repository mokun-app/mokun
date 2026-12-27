//! Design tab export: the runtime renders the HTML artifact as PDF / PNG /
//! single HTML / ZIP / PPTX (editable, or one picture per slide) or records
//! it as MP4 / GIF / WebM (`?export=`; `duration`, `fps` and `device` for a
//! recording), and the user picks the
//! destination in the native save dialog — the renderer never learns it, and
//! nothing lands in the chat folder.
//!
//! The destination is asked first: a cancelled dialog costs nothing, where a
//! render or a recording done beforehand would be thrown away. One export
//! runs at a time (a recording holds a browser page), and `cancel` drops the
//! request in flight, which hangs up on the runtime and stops the filming.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::Notify;

use crate::artifact_preview::{self, ExportOptions};
use crate::AppState;

/// An export written to disk: where, and the runtime's report-only remark on
/// it (`X-Mokun-Export-Note`, e.g. which slides of a deck stayed pictures).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedExport {
    pub path: String,
    pub note: Option<String>,
    /// The runtime's sentence for that remark, percent-encoded as sent.
    pub note_text: Option<String>,
}

/// The export in flight, if any.
#[derive(Default)]
pub struct ExportJobs {
    running: Mutex<Option<Arc<Notify>>>,
}

/// Holds the single-flight slot until the export ends, however it ends.
pub(crate) struct JobSlot<'a> {
    jobs: &'a ExportJobs,
    pub(crate) cancel: Arc<Notify>,
}

impl ExportJobs {
    pub(crate) fn claim(&self) -> Result<JobSlot<'_>, String> {
        let mut running = self
            .running
            .lock()
            .map_err(|_| "export state poisoned".to_owned())?;
        if running.is_some() {
            return Err("an export is already running".to_owned());
        }
        let cancel = Arc::new(Notify::new());
        *running = Some(Arc::clone(&cancel));
        Ok(JobSlot { jobs: self, cancel })
    }

    /// Ask the export in flight to stop; false when none runs.
    pub fn cancel(&self) -> bool {
        let Ok(running) = self.running.lock() else {
            return false;
        };
        match running.as_ref() {
            Some(cancel) => {
                cancel.notify_one();
                true
            }
            None => false,
        }
    }
}

impl Drop for JobSlot<'_> {
    fn drop(&mut self) {
        if let Ok(mut running) = self.jobs.running.lock() {
            *running = None;
        }
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn save_artifact_export(
    app: AppHandle,
    state: State<'_, AppState>,
    jobs: State<'_, ExportJobs>,
    connection_id: String,
    session_id: String,
    relative_path: String,
    format: String,
    duration: Option<u32>,
    fps: Option<u32>,
    device: Option<String>,
) -> Result<Option<SavedExport>, String> {
    artifact_preview::validate_relative_path(&relative_path).map_err(|error| error.to_string())?;
    let default_filename = artifact_preview::export_file_name(&relative_path, &format)
        .ok_or_else(|| "unsupported export".to_owned())?;
    let options = ExportOptions {
        duration,
        fps,
        device,
    }
    .validated()?;
    let slot = jobs.claim()?;

    let (tx, rx) = tokio::sync::oneshot::channel::<Option<PathBuf>>();
    app.dialog()
        .file()
        .set_file_name(&default_filename)
        .save_file(move |selected| {
            let resolved = selected.and_then(|file| file.into_path().ok());
            let _ = tx.send(resolved);
        });
    let selected = rx.await.map_err(|_| "save dialog unavailable".to_owned())?;
    let Some(destination) = selected else {
        return Ok(None);
    };

    let fetched = tokio::select! {
        fetched = state.connections.fetch_artifact_answer(
            &connection_id,
            &session_id,
            &relative_path,
            Some(&format),
            &options,
        ) => fetched,
        () = slot.cancel.notified() => return Ok(None),
    };
    let answer = fetched.map_err(|error| error.to_string())?;
    let path = destination.to_string_lossy().into_owned();
    let body = answer.body;
    tauri::async_runtime::spawn_blocking(move || std::fs::write(&destination, body))
        .await
        .map_err(|error| format!("background task failed: {error}"))?
        .map_err(|error| format!("could not save the file: {error}"))?;
    Ok(Some(SavedExport {
        path,
        note: answer.export_note,
        note_text: answer.export_note_text,
    }))
}

/// Stop the export in flight (a recording can take minutes).
#[tauri::command]
pub fn cancel_artifact_export(jobs: State<'_, ExportJobs>) -> bool {
    jobs.cancel()
}
