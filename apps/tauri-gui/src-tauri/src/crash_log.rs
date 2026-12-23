//! Backoff for a background runtime that keeps crashing (`keep_alive`).

use std::collections::HashMap;
use std::time::{Duration, Instant};

/// A background runtime that lived shorter than this when it exited counts as a crash;
/// one that lived longer was healthy and starts the count over.
/// @provenance design A runtime that survives a minute got past its start-up faults.
pub const STABLE_AFTER: Duration = Duration::from_secs(60);
/// First wait before a crashed runtime is started again; doubles per further crash.
/// @provenance design Long enough for a transient fault (port, disk) to clear.
const BACKOFF_BASE: Duration = Duration::from_secs(5);
/// Longest wait between restarts.
/// @provenance design Keeps a flapping runtime from being retried more than every few minutes.
const BACKOFF_MAX: Duration = Duration::from_secs(300);
/// Crashes in a row after which the shell stops trying for that workspace.
/// @provenance design Four tries cover a transient fault; more is a loop.
pub const MAX_CRASHES: u32 = 4;

#[derive(Debug, Clone, Copy)]
struct Crash {
    count: u32,
    retry_at: Instant,
}

/// What to do about a workspace whose background runtime crashed before.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Restart {
    Now,
    /// Backing off: ask again later.
    Wait,
    /// Too many crashes in a row: leave it down and say so.
    GiveUp,
}

/// Consecutive crashes per workspace, with the backoff between restarts.
#[derive(Default)]
pub struct CrashLog {
    entries: HashMap<String, Crash>,
}

impl CrashLog {
    fn note(&mut self, id: &str, now: Instant, reset: bool) {
        let count = if reset {
            1
        } else {
            self.entries.get(id).map_or(0, |crash| crash.count) + 1
        };
        let wait = BACKOFF_BASE
            .saturating_mul(2u32.saturating_pow(count.saturating_sub(1)))
            .min(BACKOFF_MAX);
        self.entries.insert(
            id.to_owned(),
            Crash {
                count,
                retry_at: now + wait,
            },
        );
    }

    /// The runtime exited on its own after `lived`.
    pub fn note_exit(&mut self, id: &str, lived: Duration, now: Instant) {
        self.note(id, now, lived >= STABLE_AFTER);
    }

    /// The runtime could not be started at all.
    pub fn note_start_failure(&mut self, id: &str, now: Instant) {
        self.note(id, now, false);
    }

    pub fn verdict(&self, id: &str, now: Instant) -> Restart {
        match self.entries.get(id) {
            None => Restart::Now,
            Some(crash) if crash.count >= MAX_CRASHES => Restart::GiveUp,
            Some(crash) if now < crash.retry_at => Restart::Wait,
            Some(_) => Restart::Now,
        }
    }

    /// A workspace nobody wants kept any more starts over if it is wanted again.
    pub fn forget_unwanted(&mut self, wanted: &[String]) {
        self.entries.retain(|id, _| wanted.contains(id));
    }

    /// A workspace that crashed before and whose backoff is over: due to be started again.
    pub fn restart_due(&self, id: &str, now: Instant) -> bool {
        match self.entries.get(id) {
            Some(crash) => crash.count < MAX_CRASHES && now >= crash.retry_at,
            None => false,
        }
    }

    /// Wanted workspaces the shell has given up on.
    pub fn given_up(&self, wanted: &[String]) -> Vec<String> {
        wanted
            .iter()
            .filter(|id| matches!(self.entries.get(*id), Some(c) if c.count >= MAX_CRASHES))
            .cloned()
            .collect()
    }
}
