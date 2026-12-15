//! A value the companion runtime answers for, kept in the order of the requests.

use std::sync::atomic::{AtomicU64, Ordering};

static NEXT_STAMP: AtomicU64 = AtomicU64::new(0);

fn fresh_stamp() -> u64 {
    NEXT_STAMP.fetch_add(1, Ordering::Relaxed)
}

/// Every change made here gives the value a new stamp, and an answer asked for
/// under an older one is dropped: it describes the companion before that change.
/// Stamps are never reused, so a replaced value drops the answers of the old one.
#[derive(Debug)]
pub(crate) struct Answered<T> {
    value: T,
    stamp: u64,
}

impl<T: Default> Default for Answered<T> {
    fn default() -> Self {
        Self {
            value: T::default(),
            stamp: fresh_stamp(),
        }
    }
}

impl<T> Answered<T> {
    pub(crate) fn get(&self) -> &T {
        &self.value
    }

    /// The stamp to hand back with the answer. Take it before reading the port
    /// and token: a restart in between then drops the answer.
    pub(crate) fn ask(&self) -> u64 {
        self.stamp
    }

    /// Drops every answer still on its way and returns the stamp of the request that does.
    pub(crate) fn supersede(&mut self) -> u64 {
        self.stamp = fresh_stamp();
        self.stamp
    }

    /// Stores an answer unless something changed since it was asked for.
    pub(crate) fn settle(&mut self, asked: u64, value: T) {
        if self.stamp == asked {
            self.value = value;
        }
    }

    /// A change the companion confirmed.
    pub(crate) fn change(&mut self, apply: impl FnOnce(&mut T)) {
        self.supersede();
        apply(&mut self.value);
    }
}
