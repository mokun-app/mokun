//! Tray icon, keep-alive and autostart: the native lifecycle for agents that
//! run on a schedule or folder trigger while no window is open (tracker D7/D8).
//!
//! Rust only owns what the OS makes native: whether a tray can show, what
//! closing the window does, the icon tone. The runtime decides everything else
//! (`agentsStatus.keepAlive`, who waits, next runs); the webview sends that as
//! an already-localized [`TrayPayload`] (`tray_update`) and receives menu
//! clicks as the `tray-action` event.
//!
//! One tray owner per platform behind this module: tauri's tray (tray-icon) on
//! Windows, a StatusNotifierItem (ksni, `linux_tray`) on Linux. tray-icon
//! cannot take an icon theme name or path on Linux (it writes its own temp PNG
//! and sets that directory as theme path), so the symbolic icon could never be
//! recoloured by the host, and it panics when libappindicator is missing.

mod autostart;
mod event;
#[cfg(any(target_os = "linux", test))]
mod host;
mod icons;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
mod linux_tray;
#[cfg(not(target_os = "linux"))]
mod menu;
mod payload;
pub mod policy;
mod restart;
#[cfg(not(target_os = "linux"))]
mod windows_theme;

#[cfg(test)]
mod host_test;
#[cfg(test)]
mod payload_test;
#[cfg(test)]
mod policy_test;

use std::sync::{Mutex, MutexGuard};

use serde::Serialize;
#[cfg(not(target_os = "linux"))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent};

use self::event::TrayEvent;
use self::payload::{TrayNotice, TrayPayload};
use self::policy::{
    close_action, CloseAction, Platform, QuitStep, Tone, TrayMode, UnsavedGate, WindowStep,
};

#[cfg(not(target_os = "linux"))]
use self::menu::{OPEN_ID, QUIT_ID};

pub use self::autostart::BACKGROUND_ARG;
pub use self::restart::ask_before_restart;

#[cfg(not(target_os = "linux"))]
const TRAY_ID: &str = "mokun-tray";
const MAIN_WINDOW: &str = "main";
/// Menu clicks the shell does not handle itself, carried to the webview.
pub const ACTION_EVENT: &str = "tray-action";
/// Quit was chosen while scheduled agents would stop: the webview asks, then calls
/// `tray_quit` or `tray_quit_cancel`.
pub const QUIT_REQUEST_EVENT: &str = "tray-quit-request";
/// Quit or a window close that would end the process while editor buffers hold unsaved edits:
/// the webview asks (payload: [`UnsavedAsk`]), then calls `tray_quit` or `tray_quit_cancel`.
pub const UNSAVED_QUIT_EVENT: &str = "tray-unsaved-quit-request";
const NOTICE_MARKER: &str = "tray-fallback-notice";
/// How often the Windows taskbar theme is looked at: `SystemUsesLightTheme` changes without a
/// window event (the app theme is a different setting), and the glyph has to follow it.
/// @provenance design A person flips the theme rarely and notices a glyph that lags for seconds.
#[cfg(not(target_os = "linux"))]
const THEME_POLL: std::time::Duration = std::time::Duration::from_secs(3);

#[derive(Debug, Clone, Copy)]
struct Facts {
    host: bool,
    tone: Tone,
}

struct Inner {
    payload: Option<TrayPayload>,
    facts: Facts,
    background_requested: bool,
    /// The Windows taskbar-theme poll thread runs (only while the tray is wanted).
    #[cfg(not(target_os = "linux"))]
    theme_watching: bool,
    /// Launched by autostart: the first payload decides whether the window
    /// stays (nothing keeps Mokun alive) or goes to the tray.
    start_in_background: bool,
    /// The agents-stop quit question is on screen and unanswered.
    quit_asked: bool,
    /// The webview holds unsaved editor edits (set by `tray_set_unsaved`).
    unsaved: bool,
    /// Requests that put the unsaved-edits question since it was last answered or the webview
    /// reported afresh.
    unsaved_unanswered: u8,
    /// The standing unsaved-edits question is for "Restart to update".
    restart_asked: bool,
}

/// Payload of [`UNSAVED_QUIT_EVENT`].
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct UnsavedAsk {
    /// Quitting also stops scheduled agents: the dialog says so too.
    agents_stop: bool,
    /// The question is for "Restart to update": the app comes back.
    restart: bool,
}

impl Inner {
    fn agents_stop(&self) -> bool {
        self.payload
            .as_ref()
            .is_some_and(|p| policy::agents_stop(p.keep_alive, p.paused))
    }

    fn unsaved_gate(&self, window_available: bool) -> UnsavedGate {
        policy::unsaved_gate(self.unsaved, window_available, self.unsaved_unanswered)
    }

    /// Counts a request that puts the question; the payload goes out with the event.
    fn note_unsaved_asked(&mut self) -> UnsavedAsk {
        self.unsaved_unanswered = self.unsaved_unanswered.saturating_add(1);
        self.restart_asked = false;
        UnsavedAsk {
            agents_stop: self.agents_stop(),
            restart: false,
        }
    }
}

pub struct TrayState {
    inner: Mutex<Inner>,
    #[cfg(target_os = "linux")]
    bus: Mutex<Option<std::sync::Arc<linux::SessionBus>>>,
    #[cfg(target_os = "linux")]
    item: Mutex<Option<linux_tray::LinuxTray>>,
}

impl Default for TrayState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner {
                payload: None,
                facts: Facts {
                    host: false,
                    tone: Tone::White,
                },
                background_requested: false,
                #[cfg(not(target_os = "linux"))]
                theme_watching: false,
                start_in_background: false,
                quit_asked: false,
                unsaved: false,
                unsaved_unanswered: 0,
                restart_asked: false,
            }),
            #[cfg(target_os = "linux")]
            bus: Mutex::new(None),
            #[cfg(target_os = "linux")]
            item: Mutex::new(None),
        }
    }
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn mode_of(facts: Facts) -> TrayMode {
    policy::tray_mode(Platform::current(), facts.host)
}

/// Reads the platform facts: host and pixmap tone on Linux, taskbar theme on Windows.
#[cfg(target_os = "linux")]
fn probe(app: &AppHandle) -> Facts {
    let bus = locked(&app.state::<TrayState>().bus).clone();
    let host = bus
        .as_ref()
        .map(|bus| host::host_available(bus.as_ref()))
        .unwrap_or(false);
    let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    let tone = policy::pixmap_tone(bus.as_ref().and_then(|bus| bus.color_scheme()), &desktop);
    Facts { host, tone }
}

#[cfg(not(target_os = "linux"))]
fn probe(_app: &AppHandle) -> Facts {
    let tone = if cfg!(windows) {
        windows_theme::current_tone()
    } else {
        Tone::White
    };
    Facts { host: true, tone }
}

/// Re-reads the facts and re-applies the tray on the main thread.
fn refresh(app: &AppHandle) {
    let facts = probe(app);
    locked(&app.state::<TrayState>().inner).facts = facts;
    schedule_apply(app);
}

fn schedule_apply(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || apply(&handle));
}

/// Called from `setup`. No-op on macOS (the Swift app owns the menu bar).
pub fn init(app: &AppHandle) {
    if Platform::current() == Platform::Macos {
        return;
    }
    locked(&app.state::<TrayState>().inner).start_in_background =
        std::env::args().any(|arg| arg == BACKGROUND_ARG);
    #[cfg(target_os = "linux")]
    match linux::SessionBus::connect() {
        Ok(bus) => {
            let bus = std::sync::Arc::new(bus);
            let handle = app.clone();
            bus.watch(std::sync::Arc::new(move || refresh(&handle)));
            *locked(&app.state::<TrayState>().bus) = Some(bus);
        }
        Err(error) => eprintln!("[tray] session bus unavailable: {error}"),
    }
    #[cfg(not(target_os = "linux"))]
    if Platform::current() == Platform::Windows {
        // The registry read spawns `reg`: never on the main thread or an async command.
        ensure_theme_watch(app);
        return;
    }
    refresh(app);
}

/// Windows: reads the taskbar theme now and then every [`THEME_POLL`], re-drawing the glyph when
/// it flipped. The thread runs only while a tray is wanted and ends otherwise; `apply` starts it
/// again with the next payload that wants one.
#[cfg(not(target_os = "linux"))]
fn ensure_theme_watch(app: &AppHandle) {
    if Platform::current() != Platform::Windows {
        return;
    }
    {
        let state = app.state::<TrayState>();
        let mut inner = locked(&state.inner);
        if inner.theme_watching {
            return;
        }
        inner.theme_watching = true;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        refresh(&handle);
        loop {
            std::thread::sleep(THEME_POLL);
            let state = handle.state::<TrayState>();
            let tone = windows_theme::current_tone();
            let changed = {
                let mut inner = locked(&state.inner);
                if !inner.payload.as_ref().is_some_and(TrayPayload::stays_alive) {
                    inner.theme_watching = false;
                    return;
                }
                let changed = inner.facts.tone != tone;
                inner.facts.tone = tone;
                changed
            };
            if changed {
                schedule_apply(&handle);
            }
        }
    });
}

/// Main thread: make the tray, the window and the portal match the facts and
/// the last payload.
fn apply(app: &AppHandle) {
    let state = app.state::<TrayState>();
    let (payload, facts, first_start) = {
        let mut inner = locked(&state.inner);
        let Some(payload) = inner.payload.clone() else {
            return;
        };
        let first_start = std::mem::take(&mut inner.start_in_background);
        (payload, inner.facts, first_start)
    };
    let want_tray = payload.stays_alive() && mode_of(facts) == TrayMode::Tray;
    #[cfg(not(target_os = "linux"))]
    if want_tray {
        ensure_theme_watch(app);
    }
    let tray_shown = want_tray && sync_tray(app, true, &payload, facts.tone);
    if !tray_shown {
        if want_tray {
            // The item was refused: behave as without a tray until the next probe. Applying
            // again here would only fail again.
            locked(&state.inner).facts.host = false;
        }
        sync_tray(app, false, &payload, facts.tone);
    }
    let request_background = {
        let mut inner = locked(&state.inner);
        let request = payload.stays_alive()
            && mode_of(inner.facts) == TrayMode::Minimize
            && !inner.background_requested;
        inner.background_requested |= request;
        request
    };
    if request_background {
        request_background_portal(&payload.background_reason);
    }
    place_window(app, &payload, tray_shown, first_start);
}

/// Carries out [`policy::window_step`] on the main window.
fn place_window(app: &AppHandle, payload: &TrayPayload, tray_shown: bool, first_start: bool) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let visible = window.is_visible().unwrap_or(true);
    match policy::window_step(payload.stays_alive(), tray_shown, first_start, visible) {
        WindowStep::Leave => {}
        WindowStep::Show => crate::desktop::focus_main_window(app),
        WindowStep::ShowMinimized => {
            let _ = window.show();
            let _ = window.minimize();
        }
        WindowStep::Hide => {
            let _ = window.hide();
        }
        WindowStep::Minimize => {
            let _ = window.minimize();
        }
    }
}

/// Routes a menu / tray click: the shell's own entries, else the webview.
fn route_event(app: &AppHandle, event: TrayEvent) {
    match event {
        TrayEvent::Open => crate::desktop::focus_main_window(app),
        TrayEvent::Quit => request_quit(app),
        TrayEvent::Action(id) => {
            crate::desktop::focus_main_window(app);
            let _ = app.emit_to(MAIN_WINDOW, ACTION_EVENT, id);
        }
    }
}

/// Quit from the tray: at once, or after the webview confirmed that unsaved edits or scheduled
/// agents may go.
fn request_quit(app: &AppHandle) {
    let (step, ask) = {
        let state = app.state::<TrayState>();
        let mut inner = locked(&state.inner);
        let (keep_alive, paused) = inner
            .payload
            .as_ref()
            .map_or((false, false), |p| (p.keep_alive, p.paused));
        let window = app.get_webview_window(MAIN_WINDOW).is_some();
        let gate = inner.unsaved_gate(window);
        inner.restart_asked = false;
        let step = policy::quit_step(keep_alive, paused, gate, window, inner.quit_asked);
        let mut ask = None;
        match step {
            QuitStep::Confirm => inner.quit_asked = true,
            QuitStep::ConfirmUnsaved => ask = Some(inner.note_unsaved_asked()),
            QuitStep::Exit => {}
        }
        (step, ask)
    };
    match step {
        QuitStep::Exit => app.exit(0),
        QuitStep::Confirm => {
            crate::desktop::focus_main_window(app);
            let _ = app.emit_to(MAIN_WINDOW, QUIT_REQUEST_EVENT, ());
        }
        QuitStep::ConfirmUnsaved => {
            crate::desktop::focus_main_window(app);
            let _ = app.emit_to(MAIN_WINDOW, UNSAVED_QUIT_EVENT, ask);
        }
    }
}

/// Shows, updates or removes the tray; `false` when it could not be shown.
#[cfg(target_os = "linux")]
fn sync_tray(app: &AppHandle, want: bool, payload: &TrayPayload, tone: Tone) -> bool {
    let state = app.state::<TrayState>();
    let mut item = locked(&state.item);
    if !want {
        if let Some(running) = item.take() {
            std::thread::spawn(move || running.shutdown());
        }
        return true;
    }
    if let Some(running) = item.as_ref() {
        if !running.is_closed() && running.update(payload, tone) {
            return true;
        }
        if let Some(replaced) = item.take() {
            std::thread::spawn(move || replaced.shutdown());
        }
    }
    let handle = app.clone();
    let sink: linux_tray::EventSink = std::sync::Arc::new(move |event| route_event(&handle, event));
    let theme = linux_tray::theme_path(
        crate::install_layout::resource_dir(app).ok().as_deref(),
        &std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/tray"),
    );
    match linux_tray::LinuxTray::spawn(payload, tone, theme, linux::in_flatpak(), sink) {
        Ok(running) => {
            *item = Some(running);
            true
        }
        Err(error) => {
            eprintln!("[tray] cannot register the tray item: {error}");
            false
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn sync_tray(app: &AppHandle, want: bool, payload: &TrayPayload, tone: Tone) -> bool {
    if !want {
        app.remove_tray_by_id(TRAY_ID);
        return true;
    }
    match show_tray(app, payload, tone) {
        Ok(()) => true,
        Err(error) => {
            eprintln!("[tray] cannot show the tray icon: {error}");
            false
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn show_tray(app: &AppHandle, payload: &TrayPayload, tone: Tone) -> tauri::Result<()> {
    let scale = app
        .get_webview_window(MAIN_WINDOW)
        .and_then(|window| window.scale_factor().ok())
        .unwrap_or(1.0);
    let pixels = policy::target_pixels(Platform::current(), scale);
    let image = icons::tray_image(payload.attention, tone, pixels);
    let menu = menu::build(app, payload)?;
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Some(image) = image {
            tray.set_icon(Some(image))?;
        }
        tray.set_menu(Some(menu))?;
        tray.set_tooltip(Some(payload.tooltip.as_str()))?;
        return Ok(());
    }
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip(payload.tooltip.as_str())
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            route_event(
                app,
                match event.id().as_ref() {
                    OPEN_ID => TrayEvent::Open,
                    QUIT_ID => TrayEvent::Quit,
                    other => TrayEvent::Action(other.to_owned()),
                },
            )
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                route_event(tray.app_handle(), TrayEvent::Open);
            }
        });
    if let Some(image) = image {
        builder = builder.icon(image);
    }
    builder.build(app)?;
    Ok(())
}

/// Asks the XDG Background portal (Linux, no tray host); off the main thread.
fn request_background_portal(reason: &str) {
    #[cfg(target_os = "linux")]
    {
        let reason = reason.to_owned();
        std::thread::spawn(move || {
            let flatpak_autostart = linux::in_flatpak().then_some(false);
            let result = linux::SessionBus::connect()
                .and_then(|bus| bus.request_background(&reason, flatpak_autostart, None));
            match result {
                Ok(answer) if !answer.background => {
                    eprintln!(
                        "[tray] the Background portal did not allow running in the background"
                    );
                }
                Ok(_) => {}
                Err(error) => eprintln!("[tray] Background portal request failed: {error}"),
            }
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = reason;
}

/// First time a close minimizes instead of hiding: say that Mokun keeps running.
/// The marker that stops a repeat is written only once the notification was shown.
fn notify_fallback_once(app: &AppHandle, notice: &TrayNotice) {
    use tauri_plugin_notification::NotificationExt;
    let Ok(dir) = app.path().app_data_dir() else {
        return;
    };
    policy::show_once(&dir.join(NOTICE_MARKER), || {
        app.notification()
            .builder()
            .title(notice.title.as_str())
            .body(notice.body.as_str())
            .show()
            .is_ok()
    });
}

/// Window events of the main window: close behaviour under keep-alive, and the
/// Windows taskbar theme switching live.
pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != MAIN_WINDOW {
        return;
    }
    let app = window.app_handle();
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            let state = app.state::<TrayState>();
            let (keep_alive, mode, notice, ask) = {
                let mut inner = locked(&state.inner);
                let keep_alive = inner.payload.as_ref().is_some_and(|p| p.stays_alive());
                let mode = mode_of(inner.facts);
                let gate = policy::close_unsaved_gate(
                    close_action(keep_alive, mode),
                    inner.unsaved_gate(true),
                );
                let ask = (gate == UnsavedGate::Ask).then(|| inner.note_unsaved_asked());
                let notice = inner.payload.as_ref().map(|p| p.fallback_notice.clone());
                (keep_alive, mode, notice, ask)
            };
            if let Some(ask) = ask {
                api.prevent_close();
                let _ = app.emit_to(MAIN_WINDOW, UNSAVED_QUIT_EVENT, ask);
                return;
            }
            match close_action(keep_alive, mode) {
                CloseAction::Quit => {}
                CloseAction::HideToTray => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                CloseAction::Minimize => {
                    api.prevent_close();
                    let _ = window.minimize();
                    if let Some(notice) = notice {
                        notify_fallback_once(app, &notice);
                    }
                }
            }
        }
        WindowEvent::ThemeChanged(_) if Platform::current() == Platform::Windows => {
            let handle = app.clone();
            std::thread::spawn(move || refresh(&handle));
        }
        _ => {}
    }
}

/// `RunEvent::ExitRequested` without an exit code: the last window went away.
pub fn should_prevent_exit(app: &AppHandle, explicit_exit: bool) -> bool {
    let state = app.state::<TrayState>();
    let (keep_alive, mode, ask) = {
        let mut inner = locked(&state.inner);
        let keep_alive = inner.payload.as_ref().is_some_and(|p| p.stays_alive());
        let mode = mode_of(inner.facts);
        let gate = if explicit_exit {
            UnsavedGate::Open
        } else {
            policy::close_unsaved_gate(close_action(keep_alive, mode), inner.unsaved_gate(true))
        };
        let ask = (gate == UnsavedGate::Ask).then(|| inner.note_unsaved_asked());
        (keep_alive, mode, ask)
    };
    if let Some(ask) = ask {
        crate::desktop::focus_main_window(app);
        let _ = app.emit_to(MAIN_WINDOW, UNSAVED_QUIT_EVENT, ask);
        return true;
    }
    policy::prevent_exit(keep_alive, mode, explicit_exit)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayStatus {
    /// `tray`: icon shown while keep-alive; `minimize`: no tray host, closing
    /// minimizes; `unsupported`: macOS.
    pub mode: TrayMode,
    pub flatpak: bool,
}

fn status_of(app: &AppHandle) -> TrayStatus {
    let facts = locked(&app.state::<TrayState>().inner).facts;
    TrayStatus {
        mode: mode_of(facts),
        #[cfg(target_os = "linux")]
        flatpak: linux::in_flatpak(),
        #[cfg(not(target_os = "linux"))]
        flatpak: false,
    }
}

/// The webview's latest tray state (menu, attention, keep-alive).
#[tauri::command]
pub async fn tray_update(app: AppHandle, payload: TrayPayload) -> TrayStatus {
    locked(&app.state::<TrayState>().inner).payload = Some(payload.bounded());
    schedule_apply(&app);
    status_of(&app)
}

#[tauri::command]
pub async fn tray_status(app: AppHandle) -> TrayStatus {
    status_of(&app)
}

/// The person confirmed the quit the webview asked about, or the restart to update that put
/// the same question.
#[tauri::command]
pub async fn tray_quit(app: AppHandle) -> Result<(), String> {
    let restart = std::mem::take(&mut locked(&app.state::<TrayState>().inner).restart_asked);
    if !restart {
        app.exit(0);
        return Ok(());
    }
    crate::app_update::relaunch(&app).inspect_err(|error| {
        crate::runtime_log::sidecar_event(&format!("restart to update failed: {error}"));
    })
}

/// The person kept Mokun running: the next Quit asks again.
#[tauri::command]
pub async fn tray_quit_cancel(app: AppHandle) {
    let state = app.state::<TrayState>();
    let mut inner = locked(&state.inner);
    inner.quit_asked = false;
    inner.restart_asked = false;
    inner.unsaved_unanswered = 0;
}

/// The webview reports whether editor buffers hold unsaved edits; a quit or a window close that
/// would end the process then waits for its answer. A report that changes the value (an edit,
/// or a reloaded webview that lost its buffers) means no question stands any more.
#[tauri::command]
pub async fn tray_set_unsaved(app: AppHandle, unsaved: bool) {
    let state = app.state::<TrayState>();
    let mut inner = locked(&state.inner);
    if inner.unsaved != unsaved {
        inner.unsaved_unanswered = 0;
    }
    inner.unsaved = unsaved;
}

#[tauri::command]
pub async fn autostart_status(app: AppHandle) -> bool {
    autostart::is_enabled(&app)
}

/// Resolves to the setting as stored afterwards. `reason` is the portal's
/// prompt text under Flatpak.
#[tauri::command]
pub async fn autostart_set(app: AppHandle, enabled: bool, reason: String) -> Result<bool, String> {
    autostart::set_enabled(&app, enabled, &reason)
}
