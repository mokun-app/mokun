//! How the foreground runtime and the background ones (`keep_alive`) share a
//! workspace. The foreground claims its target before it looks for a runtime;
//! the keep-alive sync starts nothing a claim covers, and a background start
//! already under way is one the foreground waits for and takes over. So a
//! workspace never has two runtimes, a background runtime that is mid-run is
//! never stopped to make room for the foreground, and a start for some other
//! workspace delays nobody.

use std::sync::{Arc, Mutex, MutexGuard};

use tokio::sync::OwnedMutexGuard;

use crate::keep_alive::covered_by_foreground;

/// The foreground runtimes being started or attached, as (path, surface).
#[derive(Default)]
pub struct ForegroundClaims {
    held: Mutex<Vec<(String, String)>>,
}

impl ForegroundClaims {
    fn held(&self) -> MutexGuard<'_, Vec<(String, String)>> {
        self.held
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn add(&self, path: &str, surface: &str) {
        self.held().push((path.to_owned(), surface.to_owned()));
    }

    pub fn remove(&self, path: &str, surface: &str) {
        let mut held = self.held();
        if let Some(index) = held.iter().position(|(p, s)| p == path && s == surface) {
            held.remove(index);
        }
    }

    /// Whether a foreground runtime on its way serves this target.
    pub fn covers(&self, path: &str, surface: &str) -> bool {
        self.held()
            .iter()
            .any(|(p, s)| covered_by_foreground(Some((p, s)), surface, path))
    }
}

/// The one background start under way: the sync holds the guard until the
/// runtime is installed (or the start failed).
pub struct Starting {
    path: String,
    surface: &'static str,
    done: Arc<tokio::sync::Mutex<()>>,
}

impl Starting {
    pub fn begin(path: &str, surface: &'static str) -> (Self, OwnedMutexGuard<()>) {
        let done = Arc::new(tokio::sync::Mutex::new(()));
        let guard = done
            .clone()
            .try_lock_owned()
            .expect("a new mutex is unlocked");
        let starting = Self {
            path: path.to_owned(),
            surface,
            done,
        };
        (starting, guard)
    }

    /// What a foreground start of `path` on `surface` has to wait for: nothing
    /// when this start is for another workspace.
    pub fn awaited_by(&self, path: &str, surface: &str) -> Option<Arc<tokio::sync::Mutex<()>>> {
        covered_by_foreground(Some((path, surface)), self.surface, &self.path)
            .then(|| self.done.clone())
    }
}
