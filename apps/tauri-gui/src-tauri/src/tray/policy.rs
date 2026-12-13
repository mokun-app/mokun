//! Tray decisions as pure functions: which kind of tray the platform offers,
//! what closing the last window does, and which icon tone to draw. The
//! functions take facts (platform, library, bus answers, registry value);
//! gathering them is `host`, `linux` and `windows_theme`.

/// Platforms the tray distinguishes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    /// The Swift app owns the menu bar; this shell adds no tray there.
    Macos,
    Windows,
    Linux,
}

impl Platform {
    pub fn current() -> Self {
        if cfg!(target_os = "macos") {
            Platform::Macos
        } else if cfg!(target_os = "windows") {
            Platform::Windows
        } else {
            Platform::Linux
        }
    }
}

/// How the app stays reachable while no window is visible.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TrayMode {
    /// A tray icon is shown; closing hides the window.
    Tray,
    /// No usable tray: closing minimizes the window instead of hiding it, so
    /// the app is never running with no visible way back.
    Minimize,
    /// No tray, normal quit behaviour (macOS).
    Unsupported,
}

/// `host_registered`: the tray can be shown. Linux: a StatusNotifier host is on the session bus
/// and the item could be registered. Windows: the last attempt to create the icon worked (the
/// notification area has no registry to ask). Without it closing minimizes instead of hiding.
pub fn tray_mode(platform: Platform, host_registered: bool) -> TrayMode {
    match platform {
        Platform::Macos => TrayMode::Unsupported,
        Platform::Windows | Platform::Linux if host_registered => TrayMode::Tray,
        Platform::Windows | Platform::Linux => TrayMode::Minimize,
    }
}

/// What the main window does after the tray was brought in line with the payload.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowStep {
    Leave,
    /// Visible and focused.
    Show,
    /// Visible, but in the taskbar: keep-alive without a tray.
    ShowMinimized,
    /// To the tray.
    Hide,
    Minimize,
}

/// The app is never left running with no visible way back: whenever no tray icon is shown and
/// the window is hidden, the window comes back. `tray_shown` is a tray that actually exists.
/// `first_start` is an autostarted launch, which goes to the tray (or the taskbar) instead of
/// opening a window while something keeps Mokun alive.
pub fn window_step(
    stays_alive: bool,
    tray_shown: bool,
    first_start: bool,
    window_visible: bool,
) -> WindowStep {
    match (stays_alive, tray_shown) {
        (true, true) if first_start => WindowStep::Hide,
        (true, false) if first_start => WindowStep::Minimize,
        (true, false) if !window_visible => WindowStep::ShowMinimized,
        (false, _) if first_start || !window_visible => WindowStep::Show,
        _ => WindowStep::Leave,
    }
}

/// What a close request on the main window does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseAction {
    /// Default behaviour: the window closes and the app quits.
    Quit,
    HideToTray,
    Minimize,
}

/// Whether the app must stay reachable with no window: the runtime says an
/// unattended agent exists (`agentsStatus.keepAlive`, paused or not), or a run
/// waits for the user, or every agent is paused. The last two keep the tray
/// (and with it "Resume") alive even if a runtime reports no keep-alive.
pub fn stays_alive(keep_alive: bool, attention: bool, paused: bool) -> bool {
    keep_alive || attention || paused
}

/// `keep_alive` here is `stays_alive`: while it is false the close behaviour
/// is exactly today's.
pub fn close_action(keep_alive: bool, mode: TrayMode) -> CloseAction {
    if !keep_alive {
        return CloseAction::Quit;
    }
    match mode {
        TrayMode::Tray => CloseAction::HideToTray,
        TrayMode::Minimize => CloseAction::Minimize,
        TrayMode::Unsupported => CloseAction::Quit,
    }
}

/// What the unsaved-edits question does to the exit that is being asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnsavedGate {
    /// Nothing unsaved (or no window to ask in): the exit is judged on its other merits.
    Open,
    /// The webview asks (again): the exit waits for its answer.
    Ask,
    /// The webview left the question unanswered through repeated requests: the exit goes
    /// through, so a webview that never responds cannot hang it.
    Escape,
}

/// Requests that put the question before an unresponsive webview lets the exit through. The
/// second one covers a double click on close, which arrives before the dialog is up.
/// @provenance design A person clicks close twice by reflex, three times only when nothing reacts.
pub const UNSAVED_ASK_LIMIT: u8 = 2;

/// `unanswered`: requests since the question was last answered or the webview reported afresh.
pub fn unsaved_gate(unsaved: bool, window_available: bool, unanswered: u8) -> UnsavedGate {
    match (unsaved && window_available, unanswered < UNSAVED_ASK_LIMIT) {
        (false, _) => UnsavedGate::Open,
        (true, true) => UnsavedGate::Ask,
        (true, false) => UnsavedGate::Escape,
    }
}

/// The window close only asks where it would end the process: hiding or minimizing loses no
/// buffer (the webview stays alive).
pub fn close_unsaved_gate(action: CloseAction, gate: UnsavedGate) -> UnsavedGate {
    if action == CloseAction::Quit {
        gate
    } else {
        UnsavedGate::Open
    }
}

/// Quitting ends every schedule and folder trigger until Mokun is opened again: `keep_alive` is
/// the runtime's "an unattended agent exists", `paused` that every agent is paused anyway.
pub fn agents_stop(keep_alive: bool, paused: bool) -> bool {
    keep_alive && !paused
}

/// What the tray's Quit does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuitStep {
    /// Nothing would be lost: quit at once.
    Exit,
    /// The webview asks first (a dialog naming what stops).
    Confirm,
    /// The webview asks first (a dialog naming the files with unsaved edits, and the agents
    /// that stop when they apply too).
    ConfirmUnsaved,
}

/// Quit asks while edits are unsaved or some schedule would otherwise fire. Without a window to
/// ask in, or when the agents question was already put and not answered, Quit is not held back.
pub fn quit_step(
    keep_alive: bool,
    paused: bool,
    gate: UnsavedGate,
    window_available: bool,
    agents_asked: bool,
) -> QuitStep {
    match gate {
        UnsavedGate::Ask => QuitStep::ConfirmUnsaved,
        UnsavedGate::Escape => QuitStep::Exit,
        UnsavedGate::Open
            if agents_stop(keep_alive, paused) && window_available && !agents_asked =>
        {
            QuitStep::Confirm
        }
        UnsavedGate::Open => QuitStep::Exit,
    }
}

/// An exit request without an exit code means the last window went away; keep
/// the process (and with it the runtime sidecar) while keep-alive holds.
pub fn prevent_exit(keep_alive: bool, mode: TrayMode, explicit_exit_code: bool) -> bool {
    !explicit_exit_code && close_action(keep_alive, mode) != CloseAction::Quit
}

/// Glyph colour: black on light panels, white on dark ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tone {
    Black,
    White,
}

/// `SystemUsesLightTheme` (taskbar / tray theme); unreadable means a dark
/// taskbar, the Windows default.
pub fn windows_tone(system_uses_light_theme: Option<bool>) -> Tone {
    match system_uses_light_theme {
        Some(true) => Tone::Black,
        _ => Tone::White,
    }
}

/// Desktops whose top panel stays dark whatever the colour scheme says.
const DARK_PANEL_DESKTOPS: [&str; 4] = ["gnome", "ubuntu", "unity", "pantheon"];

/// Tone of the ARGB pixmap sent to StatusNotifier hosts that ignore the icon
/// name (named symbolic icons are recoloured by the host and need no tone).
/// White unless the portal reports a light scheme AND the desktop's panel
/// follows it: GNOME, Ubuntu, Unity and elementary keep a dark bar in a light
/// scheme. `desktop` is `XDG_CURRENT_DESKTOP` (colon separated).
pub fn pixmap_tone(color_scheme: Option<u32>, desktop: &str) -> Tone {
    let dark_panel = desktop
        .to_ascii_lowercase()
        .split(':')
        .any(|part| DARK_PANEL_DESKTOPS.contains(&part));
    match (color_scheme, dark_panel) {
        (Some(2), false) => Tone::Black,
        _ => Tone::White,
    }
}

/// Pixel size to draw the glyph at: Windows follows the display scale of the
/// 16 px notification-area slot, Linux hosts size the slot themselves.
#[cfg_attr(target_os = "linux", allow(dead_code))]
pub fn target_pixels(platform: Platform, scale_factor: f64) -> u32 {
    match platform {
        Platform::Windows => (16.0 * scale_factor.clamp(1.0, 3.0)).round() as u32,
        _ => 48,
    }
}

/// Raster sizes shipped (`scripts/build-tray-icons.mjs`: 16/20/24/32/48 and
/// their @2x), as pixel edges.
pub const FRAME_PIXELS: [u32; 8] = [16, 20, 24, 32, 40, 48, 64, 96];

/// The shipped frame closest to `pixels` (ties go to the larger one).
pub fn nearest_frame(pixels: u32) -> u32 {
    let mut best = FRAME_PIXELS[0];
    for candidate in FRAME_PIXELS {
        let better = candidate.abs_diff(pixels) <= best.abs_diff(pixels);
        if better {
            best = candidate;
        }
    }
    best
}

/// Parses `reg query ... /v SystemUsesLightTheme` output (`REG_DWORD 0x1`).
pub fn parse_reg_dword(output: &str) -> Option<bool> {
    let line = output.lines().find(|line| line.contains("REG_DWORD"))?;
    let raw = line.split_whitespace().last()?;
    let value = u32::from_str_radix(raw.trim_start_matches("0x"), 16).ok()?;
    Some(value != 0)
}

/// What the XDG Background portal answered to `RequestBackground`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PortalAnswer {
    /// The app may run in the background.
    pub background: bool,
    /// The app will start at login.
    pub autostart: bool,
}

/// Reads the portal's `Response` signal: `response` 0 is "granted", 1 "the
/// user said no", 2 "ended otherwise"; `background` / `autostart` are the
/// result keys. Anything but a granted response reads as denied, and an
/// absent key as off, so a setting is never shown as on without the portal
/// saying so.
pub fn portal_answer(
    response: u32,
    background: Option<bool>,
    autostart: Option<bool>,
) -> PortalAnswer {
    if response != 0 {
        return PortalAnswer {
            background: false,
            autostart: false,
        };
    }
    PortalAnswer {
        background: background.unwrap_or(false),
        autostart: autostart.unwrap_or(false),
    }
}

/// Win32 menus read `&` as a mnemonic marker; `&&` is a literal one. Agent
/// titles come from the user, so a title like "Q&A digest" must keep its `&`.
pub fn escape_mnemonic(text: &str) -> String {
    text.replace('&', "&&")
}

/// An autostarted (or otherwise background) launch carries `--background`:
/// it must not pull an already running instance's window to the front.
pub fn is_background_launch<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .any(|arg| arg.as_ref() == super::autostart::BACKGROUND_ARG)
}

/// Runs `show` and, only when it reports that the notice was shown, leaves
/// the marker that stops it from being shown again. A notice that failed to
/// appear (no notification service yet) is tried again next time.
pub fn show_once(marker: &std::path::Path, show: impl FnOnce() -> bool) -> bool {
    if marker.exists() {
        return false;
    }
    if !show() {
        return false;
    }
    if let Some(parent) = marker.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(marker, b"1");
    true
}

/// What the portal starts at login: this executable, told it is a background
/// launch. Without it the portal runs the desktop file's `Exec`, which opens a window.
pub fn portal_commandline(exe: &str) -> Vec<String> {
    vec![exe.to_owned(), super::autostart::BACKGROUND_ARG.to_owned()]
}
