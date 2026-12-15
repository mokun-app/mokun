//! Window lifecycle helpers for the native shell.
//!
//! Single-instance launch focuses the existing window and forwards the open
//! intent instead of starting a second backend. The window is chromeless
//! (`decorations: false`): the webview owns the titlebar, drag regions, and
//! window controls, and command hotkeys (New Chat, Settings, Find, Stop) live
//! in the webview. The native menu below is installed on macOS only; Windows
//! and Linux render the same commands in-window (`src/features/shell/AppMenu.tsx`).

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const MENU_EVENT: &str = "mokun://menu";

/// Build the OS-owned command surface used by the Swift app as well. Keeping
/// exports in File removes the duplicate in-window toolbar without making the
/// feature undiscoverable. The default menu supplies platform-standard Edit,
/// Window, Help, app and quit behavior.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn build_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    let new_chat = MenuItem::with_id(app, "new-chat", "New Chat", true, Some("CmdOrCtrl+N"))?;
    let new_incognito_chat = MenuItem::with_id(
        app,
        "new-incognito-chat",
        "New Incognito Chat",
        true,
        Some("CmdOrCtrl+Shift+N"),
    )?;
    let open_folder = MenuItem::with_id(
        app,
        "open-folder",
        "Open Folder…",
        true,
        Some("CmdOrCtrl+O"),
    )?;
    let export_markdown = MenuItem::with_id(
        app,
        "export-markdown",
        "Export as Markdown…",
        true,
        None::<&str>,
    )?;
    let export_html = MenuItem::with_id(app, "export-html", "Export as HTML…", true, None::<&str>)?;
    let export_json = MenuItem::with_id(app, "export-json", "Export as JSON…", true, None::<&str>)?;
    let export_pdf = MenuItem::with_id(app, "export-pdf", "Export as PDF…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let separator = PredefinedMenuItem::separator(app)?;

    let existing_file = menu.items()?.into_iter().find_map(|item| {
        let submenu = item.as_submenu()?;
        (submenu.text().ok()?.as_str() == "File").then(|| submenu.clone())
    });
    if let Some(file) = existing_file {
        file.insert_items(
            &[
                &new_chat,
                &new_incognito_chat,
                &open_folder,
                &separator,
                &export_markdown,
                &export_html,
                &export_json,
                &export_pdf,
                &PredefinedMenuItem::separator(app)?,
                #[cfg(not(target_os = "macos"))]
                &settings,
                #[cfg(not(target_os = "macos"))]
                &PredefinedMenuItem::separator(app)?,
            ],
            0,
        )?;
    } else {
        let file = Submenu::with_items(
            app,
            "File",
            true,
            &[
                &new_chat,
                &new_incognito_chat,
                &open_folder,
                &separator,
                &export_markdown,
                &export_html,
                &export_json,
                &export_pdf,
                &PredefinedMenuItem::separator(app)?,
                &settings,
            ],
        )?;
        let insertion = usize::from(cfg!(target_os = "macos"));
        menu.insert(&file, insertion)?;
    }
    #[cfg(target_os = "macos")]
    if let Some(app_menu) = menu
        .items()?
        .first()
        .and_then(|item| item.as_submenu().cloned())
    {
        app_menu.insert_items(&[&settings, &PredefinedMenuItem::separator(app)?], 1)?;
    }
    let show_onboarding = MenuItem::with_id(
        app,
        "show-onboarding",
        "Show Welcome Again…",
        true,
        None::<&str>,
    )?;
    if let Some(help) = menu
        .get(tauri::menu::HELP_SUBMENU_ID)
        .and_then(|item| item.as_submenu().cloned())
    {
        help.append(&show_onboarding)?;
    } else {
        menu.append(&Submenu::with_items(
            app,
            "Help",
            true,
            &[&show_onboarding],
        )?)?;
    }
    Ok(menu)
}

/// Forward only Mokun-owned ids; predefined OS menu items retain Tauri's
/// native handling and never enter the webview command plane.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, event: tauri::menu::MenuEvent) {
    let id = event.id().as_ref();
    if matches!(
        id,
        "new-chat"
            | "new-incognito-chat"
            | "open-folder"
            | "settings"
            | "export-markdown"
            | "export-html"
            | "export-json"
            | "export-pdf"
            | "show-onboarding"
    ) {
        let _ = app.emit(MENU_EVENT, id);
    }
}

/// Window label owned by the primary webview. Native commands are scoped to
/// this label; preview webviews get no command permissions.
pub const MAIN_WINDOW_LABEL: &str = "main";

/// Focus and raise the main window (single-instance second-launch path).
pub fn focus_main_window<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Share of the work area a window that does not fit is shrunk to.
const SCREEN_SHARE: f64 = 0.94;

/// The size a window must take to fit `area`, keeping each dimension that
/// already fits; `None` when it fits as it is.
pub fn fitted_size(window: (u32, u32), area: (u32, u32)) -> Option<(u32, u32)> {
    if window.0 <= area.0 && window.1 <= area.1 {
        return None;
    }
    let shrink = |have: u32, room: u32| {
        if have <= room {
            have
        } else {
            (f64::from(room) * SCREEN_SHARE) as u32
        }
    };
    Some((shrink(window.0, area.0), shrink(window.1, area.1)))
}

/// macOS keeps a window inside its screen; Windows and Linux do not, so a
/// default or restored main window larger than the monitor's work area (a
/// 1080p screen at 200 % is 960 × 540) is shrunk to fit, its minimum size
/// relaxed to match, and centered.
pub fn fit_main_window_to_screen<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) else {
        return;
    };
    let area = monitor.work_area().size;
    let Some((width, height)) = fitted_size((size.width, size.height), (area.width, area.height))
    else {
        return;
    };
    // The configured minimum may itself exceed the screen (600 logical px tall).
    let scale = monitor.scale_factor();
    let configured = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN_WINDOW_LABEL)
        .map(|w| (w.min_width.unwrap_or(0.0), w.min_height.unwrap_or(0.0)))
        .unwrap_or_default();
    let min = |logical: f64, fitted: u32| ((logical * scale) as u32).min(fitted);
    let _ = window.set_min_size(Some(tauri::PhysicalSize::new(
        min(configured.0, width),
        min(configured.1, height),
    )));
    let _ = window.set_size(tauri::PhysicalSize::new(width, height));
    let _ = window.center();
}

/// The palette's `sidebarBackground` (`contracts/palette.json`, pinned to the
/// generated CSS by `desktop_test.rs`): the window and its webview paint the
/// ground tone before the first frame, so a start shows no white page and no
/// sheet-coloured frame.
pub const LIGHT_GROUND: (u8, u8, u8) = (0xFA, 0xF9, 0xF5);
pub const DARK_GROUND: (u8, u8, u8) = (0x22, 0x22, 0x20);

/// The ground for the system's light or dark mode.
pub fn window_ground(theme: tauri::Theme) -> (u8, u8, u8) {
    match theme {
        tauri::Theme::Dark => DARK_GROUND,
        _ => LIGHT_GROUND,
    }
}

/// Set once at start: the main window shows a Mica backdrop, so the webview paints its ground
/// translucent over it. Only Windows 11 grants Mica (the window is transparent on Windows only,
/// `tauri.windows.conf.json`); everywhere else the ground stays the opaque tone.
static TRANSLUCENT_GROUND: AtomicBool = AtomicBool::new(false);

/// Whether the main window's ground lets the Mica backdrop through (capability report).
pub fn translucent_ground() -> bool {
    TRANSLUCENT_GROUND.load(Ordering::Relaxed)
}

/// What a browser does and a desktop window does not: a white page before the
/// first frame, and browser keys (reload, find, print, caret browsing,
/// back / forward, DevTools) handled by the web view. Editing and movement
/// keys (copy, paste, select all, undo, Home / End) stay as they are, and the
/// app's own shortcuts still receive every key.
pub fn make_main_window_native<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let theme = window.theme().unwrap_or(tauri::Theme::Light);
    let translucent = apply_backdrop(&window, theme == tauri::Theme::Dark);
    TRANSLUCENT_GROUND.store(translucent, Ordering::Relaxed);
    let color = if translucent {
        tauri::window::Color(0, 0, 0, 0)
    } else {
        let (r, g, b) = window_ground(theme);
        tauri::window::Color(r, g, b, 255)
    };
    let _ = window.set_background_color(Some(color));
    #[cfg(windows)]
    let _ = window.with_webview(|webview| {
        disable_browser_keys(&webview.controller());
        keep_text_context_menu_only(&webview.controller());
    });
}

/// The app's own light / dark mode for the backdrop, which otherwise follows the system's.
#[tauri::command]
pub fn set_window_ground_theme(window: tauri::WebviewWindow, dark: bool) {
    if window.label() == MAIN_WINDOW_LABEL && translucent_ground() {
        let _ = apply_backdrop(&window, dark);
    }
}

/// Mica behind the window, tinted light or dark; false where the system refuses it.
#[cfg(windows)]
fn apply_backdrop<R: Runtime>(window: &tauri::WebviewWindow<R>, dark: bool) -> bool {
    window_vibrancy::apply_mica(window, Some(dark)).is_ok()
}

#[cfg(not(windows))]
fn apply_backdrop<R: Runtime>(_window: &tauri::WebviewWindow<R>, _dark: bool) -> bool {
    false
}

/// The browser's own right-click menu (Back, Refresh, Save as, Print) is not
/// an app's: it is suppressed in every frame, the Design preview's included,
/// and kept only where Windows shows a text menu too — an editable field or a
/// selection (Cut / Copy / Paste). The page-defaults guard does the same for
/// the main document but cannot reach a frame of another origin.
#[cfg(windows)]
fn keep_text_context_menu_only(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
) {
    use webview2_com::ContextMenuRequestedEventHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_11;
    use windows_core::{Interface, BOOL};
    // SAFETY: COM calls on the live controller of this window, made on its UI
    // thread (`with_webview` runs the closure there); the handler runs there too.
    unsafe {
        let Ok(core) = controller.CoreWebView2() else {
            return;
        };
        let Ok(core) = core.cast::<ICoreWebView2_11>() else {
            return;
        };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else { return Ok(()) };
            let target = args.ContextMenuTarget()?;
            let mut editable = BOOL::default();
            let mut selection = BOOL::default();
            target.IsEditable(&mut editable)?;
            target.HasSelection(&mut selection)?;
            if !editable.as_bool() && !selection.as_bool() {
                args.SetHandled(true)?;
                return Ok(());
            }
            drop_browser_items(&args.MenuItems()?)
        }));
        let mut token = 0i64;
        if let Err(error) = core.add_ContextMenuRequested(&handler, &mut token) {
            eprintln!("[desktop] WebView2 context menu handler failed: {error}");
        }
    }
}

/// Entries of the text menu a Windows edit control does not have; WebView2
/// names items by their unlocalized English label in lower camel case. Any
/// submenu goes too (Writing direction, More tools): an edit control has none.
#[cfg(windows)]
const BROWSER_ONLY_ITEMS: [&str; 2] = ["moreTools", "inspectElement"];

#[cfg(windows)]
fn drop_browser_items(
    items: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2ContextMenuItemCollection,
) -> windows_core::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU,
    };
    // SAFETY: called from the ContextMenuRequested handler on the UI thread,
    // on the collection WebView2 handed to it.
    unsafe {
        let mut count = 0u32;
        items.Count(&mut count)?;
        for index in (0..count).rev() {
            let item = items.GetValueAtIndex(index)?;
            let mut name = windows_core::PWSTR::null();
            item.Name(&mut name)?;
            let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
            item.Kind(&mut kind)?;
            if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU
                || BROWSER_ONLY_ITEMS.contains(&webview2_com::take_pwstr(name).as_str())
            {
                items.RemoveValueAtIndex(index)?;
            }
        }
    }
    Ok(())
}

#[cfg(windows)]
fn disable_browser_keys(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows_core::Interface;
    // SAFETY: COM calls on the live controller of this window, made on its UI
    // thread (`with_webview` runs the closure there).
    unsafe {
        let Ok(core) = controller.CoreWebView2() else {
            return;
        };
        let Ok(settings) = core.Settings() else {
            return;
        };
        if let Ok(settings) = settings.cast::<ICoreWebView2Settings3>() {
            let _ = settings.SetAreBrowserAcceleratorKeysEnabled(false);
        }
    }
}
