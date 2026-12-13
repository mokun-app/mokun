//! The Windows system menu (Restore / Move / Size / Minimize / Maximize /
//! Close) for the frameless main window. The webview draws the caption, so
//! Windows never opens the menu itself: a right click on an empty part of the
//! title bar and Alt+Space ask for it here, and the chosen item goes back to
//! the window as the `WM_SYSCOMMAND` the system would have sent.

#![cfg_attr(not(windows), allow(dead_code))]

const SC_SIZE: u32 = 0xF000;
const SC_MOVE: u32 = 0xF010;
const SC_MINIMIZE: u32 = 0xF020;
const SC_MAXIMIZE: u32 = 0xF030;
const SC_CLOSE: u32 = 0xF060;
const SC_RESTORE: u32 = 0xF120;

/// Which items are enabled, as Windows greys them: a maximized window can
/// neither move nor resize, a minimized one only restores or closes.
pub(crate) fn item_states(maximized: bool, minimized: bool, resizable: bool) -> [(u32, bool); 6] {
    let floating = !maximized && !minimized;
    [
        (SC_RESTORE, maximized || minimized),
        (SC_MOVE, floating),
        (SC_SIZE, floating && resizable),
        (SC_MINIMIZE, !minimized),
        (SC_MAXIMIZE, !maximized && resizable),
        (SC_CLOSE, true),
    ]
}

/// The item shown in bold: Restore while the window is not floating, else Close.
pub(crate) fn default_item(maximized: bool, minimized: bool) -> u32 {
    if maximized || minimized {
        SC_RESTORE
    } else {
        SC_CLOSE
    }
}

/// Opens the system menu of the main window, at the cursor or (keyboard)
/// at the window's top-left like Alt+Space in native apps. No renderer input
/// beyond that flag; other windows are refused.
#[tauri::command]
pub fn show_window_system_menu(window: tauri::WebviewWindow, at_cursor: bool) {
    if window.label() != crate::desktop::MAIN_WINDOW_LABEL {
        return;
    }
    #[cfg(windows)]
    {
        let target = window.clone();
        let _ = window.run_on_main_thread(move || track_system_menu(&target, at_cursor));
    }
    #[cfg(not(windows))]
    let _ = at_cursor;
}

#[cfg(windows)]
fn track_system_menu(window: &tauri::WebviewWindow, at_cursor: bool) {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMenu, IsIconic, IsZoomed, PostMessageW, SetForegroundWindow, SetMenuDefaultItem,
        TrackPopupMenu, TPM_LEFTALIGN, TPM_RETURNCMD, TPM_RIGHTBUTTON, TPM_TOPALIGN, WM_SYSCOMMAND,
    };
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    // SAFETY: Win32 calls on this window's own handle, made on its UI thread
    // (`run_on_main_thread`); the menu belongs to the window and is not freed.
    unsafe {
        let menu = GetSystemMenu(hwnd, false);
        if menu.is_invalid() {
            return;
        }
        let maximized = IsZoomed(hwnd).as_bool();
        let minimized = IsIconic(hwnd).as_bool();
        apply_states(
            menu,
            item_states(maximized, minimized, window.is_resizable().unwrap_or(true)),
        );
        let _ = SetMenuDefaultItem(menu, default_item(maximized, minimized), 0);
        let (x, y) = anchor(window, at_cursor);
        let _ = SetForegroundWindow(hwnd);
        let chosen = TrackPopupMenu(
            menu,
            TPM_LEFTALIGN | TPM_TOPALIGN | TPM_RIGHTBUTTON | TPM_RETURNCMD,
            x,
            y,
            None,
            hwnd,
            None,
        );
        if chosen.0 != 0 {
            let _ = PostMessageW(
                Some(hwnd),
                WM_SYSCOMMAND,
                WPARAM(chosen.0 as usize),
                LPARAM(0),
            );
        }
    }
}

#[cfg(windows)]
unsafe fn apply_states(
    menu: windows::Win32::UI::WindowsAndMessaging::HMENU,
    states: [(u32, bool); 6],
) {
    use windows::Win32::UI::WindowsAndMessaging::{
        EnableMenuItem, MF_BYCOMMAND, MF_ENABLED, MF_GRAYED,
    };
    for (command, enabled) in states {
        let state = if enabled { MF_ENABLED } else { MF_GRAYED };
        let _ = EnableMenuItem(menu, command, MF_BYCOMMAND | state);
    }
}

/// Screen position in physical pixels: the cursor, or the client area's top-left.
#[cfg(windows)]
fn anchor(window: &tauri::WebviewWindow, at_cursor: bool) -> (i32, i32) {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut point = POINT { x: 0, y: 0 };
    // SAFETY: out-pointer to a local POINT; handle of this window.
    unsafe {
        if at_cursor {
            let _ = GetCursorPos(&mut point);
        } else if let Ok(hwnd) = window.hwnd() {
            let _ = ClientToScreen(hwnd, &mut point);
        }
    }
    (point.x, point.y)
}
