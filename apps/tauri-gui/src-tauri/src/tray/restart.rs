//! "Restart to update" ends the process like a quit does, so unsaved editor
//! edits hold it the same way: the webview asks, and its confirmation
//! (`tray_quit`) restarts instead of quitting.

use tauri::{AppHandle, Emitter, Manager};

use super::{locked, TrayState, UnsavedGate, MAIN_WINDOW, UNSAVED_QUIT_EVENT};

/// True when the question was put: the restart waits for the answer. Agents run
/// again after a restart, so the question names only the unsaved files.
pub fn ask_before_restart(app: &AppHandle) -> bool {
    let ask = {
        let state = app.state::<TrayState>();
        let mut inner = locked(&state.inner);
        let window = app.get_webview_window(MAIN_WINDOW).is_some();
        if inner.unsaved_gate(window) != UnsavedGate::Ask {
            return false;
        }
        let mut ask = inner.note_unsaved_asked();
        ask.agents_stop = false;
        ask.restart = true;
        inner.restart_asked = true;
        ask
    };
    crate::desktop::focus_main_window(app);
    let _ = app.emit_to(MAIN_WINDOW, UNSAVED_QUIT_EVENT, ask);
    true
}
