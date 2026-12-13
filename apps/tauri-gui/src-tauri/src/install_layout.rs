//! Where the bundled resources (runtime, Python, ffmpeg, Chromium, tray
//! icons) live for this process.
//!
//! A Tauri bundle keeps them next to the executable (`resource_dir`). An
//! install by `mokun-setup` keeps each version in `versions/<label>/` and
//! starts the stable `Mokun.exe` at the install root, so the resources are
//! the active version's folder. The folder is pinned when first asked: an
//! update that activates a newer version while this process runs must not
//! move its runtime underneath it.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use mokun_install::InstallRoot;
use tauri::{AppHandle, Manager};

static VERSION_DIR: OnceLock<Option<PathBuf>> = OnceLock::new();

pub(crate) fn resource_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    let pinned = VERSION_DIR.get_or_init(|| {
        std::env::current_exe()
            .ok()
            .and_then(|exe| version_dir_for(&exe))
    });
    match pinned {
        Some(dir) => Ok(dir.clone()),
        None => app.path().resource_dir(),
    }
}

/// The version folder an executable runs from, when it belongs to an
/// install-engine install: its own folder when it sits inside `versions/`,
/// else the active version of the root it sits in.
pub(crate) fn version_dir_for(exe: &Path) -> Option<PathBuf> {
    let root = InstallRoot::of_executable(exe)?;
    let own = exe.parent()?;
    if own.parent() == Some(root.versions_dir().as_path()) {
        return Some(own.to_path_buf());
    }
    let label = root.read_state().ok()?.current?;
    Some(root.version_dir(&label))
}

/// The install root, when this process was installed by `mokun-setup`.
pub(crate) fn install_root() -> Option<InstallRoot> {
    InstallRoot::of_executable(&std::env::current_exe().ok()?)
}
