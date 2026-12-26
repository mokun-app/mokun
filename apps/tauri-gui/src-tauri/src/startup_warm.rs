//! Reads the runtime's startup files in parallel while it starts. An on-access
//! scanner checks every file on its first open after an install, an update, a
//! reboot or a signature update, about 10 ms per module; Node opens its ~3,400
//! startup modules one after another, so a cold start waited ~40 s on serial
//! scans. Opened here on every core at once, the scans run side by side and
//! Node finds the files checked (measured in the Windows VM: 43.7 s → 10.8 s).
//! The list is recorded at staging (`scripts/record-startup-files.mjs`); when
//! files are already checked the reads cost a few hundred milliseconds of
//! background I/O.

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

/// Beside the runtime's `host-dist`, one '/'-separated relative path per line.
pub const STARTUP_FILES: &str = "startup-files.txt";

/// The listed files under `runtime_root`; lines that are empty, absolute or
/// climb out of the root are skipped.
pub fn startup_files(runtime_root: &Path, list: &str) -> Vec<PathBuf> {
    list.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(Path::new)
        .filter(|relative| {
            relative
                .components()
                .all(|part| matches!(part, Component::Normal(_)))
        })
        .map(|relative| runtime_root.join(relative))
        .collect()
}

/// Starts the parallel reads and returns at once; a missing list (a dev
/// sidecar staged without one) reads nothing.
pub fn warm(runtime_root: &Path) {
    let Ok(list) = std::fs::read_to_string(runtime_root.join(STARTUP_FILES)) else {
        return;
    };
    let files = Arc::new(startup_files(runtime_root, &list));
    let threads = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(1);
    for first in 0..threads {
        let files = Arc::clone(&files);
        let _ = std::thread::Builder::new()
            .name(format!("startup-warm-{first}"))
            .spawn(move || {
                for file in files.iter().skip(first).step_by(threads) {
                    if let Ok(mut opened) = std::fs::File::open(file) {
                        let _ = std::io::copy(&mut opened, &mut std::io::sink());
                    }
                }
            });
    }
}
