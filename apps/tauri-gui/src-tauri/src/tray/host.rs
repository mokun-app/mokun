//! StatusNotifier host detection (Linux). A tray icon only shows when
//! `org.kde.StatusNotifierWatcher` has an owner AND reports a registered
//! host; the bus is reached through [`SniBus`] so the decision is testable
//! without a session bus (`linux.rs` is the real implementation).

#[cfg(target_os = "linux")]
pub const WATCHER_NAME: &str = "org.kde.StatusNotifierWatcher";

/// The two session-bus questions host detection asks.
pub trait SniBus {
    fn watcher_has_owner(&self) -> Result<bool, String>;
    fn host_registered(&self) -> Result<bool, String>;
}

/// An answer that cannot be read counts as "no host": the fallback (minimize)
/// is safe, a tray nobody sees is not.
pub fn host_available(bus: &dyn SniBus) -> bool {
    match bus.watcher_has_owner() {
        Ok(true) => bus.host_registered().unwrap_or(false),
        _ => false,
    }
}
