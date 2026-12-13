//! Code runtimes a paired phone woke. The phone is using such a runtime, so it is kept for a window
//! after its last wake (every wake renews it), the same window the Mac app gives
//! (`RuntimeManager.phoneKeepSeconds`). Pure bookkeeping; `keep_alive` starts and stops them.

use std::time::{Duration, Instant};

use crate::keep_alive::same_path;

/// How long a phone-woken runtime stays after its last wake.
/// @provenance design
pub const PHONE_KEEP: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
pub struct PhoneKept {
    /// Repo roots with the end of their window, oldest wake first.
    woken: Vec<(String, Instant)>,
}

impl PhoneKept {
    /// Keeps `path` for a fresh window. At most the pool's slots less the one in front stay; the
    /// least recently woken go first.
    pub fn wake(&mut self, path: &str, now: Instant, slots: usize) {
        self.woken.retain(|(kept, _)| !same_path(kept, path));
        self.woken.push((path.to_owned(), now + PHONE_KEEP));
        let room = slots.saturating_sub(1).max(1);
        let excess = self.woken.len().saturating_sub(room);
        self.woken.drain(..excess);
    }

    /// Drops the runtimes whose window is over; whether any went.
    pub fn expire(&mut self, now: Instant) -> bool {
        let before = self.woken.len();
        self.woken.retain(|(_, until)| *until > now);
        self.woken.len() != before
    }

    /// The repo roots still kept, oldest wake first.
    pub fn paths(&self) -> Vec<String> {
        self.woken.iter().map(|(path, _)| path.clone()).collect()
    }

    /// The companion stopped: no phone is using any of them.
    pub fn clear(&mut self) {
        self.woken.clear();
    }
}
