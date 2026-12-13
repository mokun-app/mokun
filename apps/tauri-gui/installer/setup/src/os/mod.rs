//! Operating-system integration. Windows is the product; the other build only
//! exists so the window and the jobs can be exercised on a development Mac.

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use self::windows::*;

#[cfg(not(windows))]
mod other;
#[cfg(not(windows))]
pub use self::other::*;

/// Matches the Tauri `identifier`: the Start menu shortcut carries it as
/// AppUserModelID so notifications and taskbar pins resolve to the app.
#[cfg_attr(not(windows), allow(dead_code))]
pub const APP_USER_MODEL_ID: &str = "app.mokun.desktop";
#[cfg_attr(not(windows), allow(dead_code))]
pub const PRODUCT: &str = "Mokun";
