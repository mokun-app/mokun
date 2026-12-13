//! The install and uninstall jobs, independent of how progress is shown.

use std::fs;
use std::thread;
use std::time::Duration;

use mokun_install::progress::Silent;
use mokun_install::{activate, cleanup, stage_release, EmbeddedSource, Progress};

use crate::{os, Mode, Plan, UPDATE_FEED};

pub struct InstallOptions {
    #[cfg_attr(not(windows), allow(dead_code))]
    pub desktop_shortcut: bool,
}

pub struct Installed {
    pub version: String,
    /// Mokun was open during the update; the new version starts next launch.
    pub was_running: bool,
}

pub fn install(
    plan: &Plan,
    options: &InstallOptions,
    progress: &dyn Progress,
) -> Result<Installed, String> {
    let (index, release) = plan.payload.as_ref().ok_or("no release to install")?;
    let root = &plan.root;
    fs::create_dir_all(root.path()).map_err(|e| format!("{}: {e}", root.path().display()))?;
    if plan.mode == Mode::Install {
        os::remove_legacy_install();
    }
    let source = EmbeddedSource::new(&plan.exe, index);
    let staged = stage_release(root, release, &source, progress).map_err(|e| e.to_string())?;
    let was_running = os::app_running(root.path());
    activate(root, &staged.label).map_err(|e| e.to_string())?;
    let mut state = root.read_state().map_err(|e| e.to_string())?;
    if state.feed.is_none() {
        state.feed = UPDATE_FEED.filter(|f| !f.is_empty()).map(str::to_string);
        root.write_state(&state).map_err(|e| e.to_string())?;
    }
    os::integrate(root, release, &plan.exe, index.start, options)
        .map_err(|e| format!("Start menu and uninstall entry: {e}"))?;
    let _ = cleanup(root);
    Ok(Installed {
        version: release.version.clone(),
        was_running,
    })
}

pub fn uninstall(plan: &Plan, remove_data: bool) -> Result<(), String> {
    let root = plan.root.path();
    os::stop_app(root);
    os::disintegrate(&plan.root);
    let mut last = None;
    for _ in 0..8 {
        match fs::remove_dir_all(root) {
            Ok(()) => {
                last = None;
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                last = None;
                break;
            }
            Err(e) => last = Some(e),
        }
        // A just-stopped process can hold its image for a moment.
        thread::sleep(Duration::from_millis(500));
    }
    if remove_data {
        os::remove_user_data();
    }
    os::schedule_self_delete(&plan.exe);
    match last {
        Some(e) => Err(format!("{}: {e}", root.display())),
        None => Ok(()),
    }
}

pub fn run_headless(plan: &Plan, remove_data: bool) -> bool {
    let result = match plan.mode {
        Mode::Uninstall => uninstall(plan, remove_data),
        Mode::Install | Mode::Update => install(
            plan,
            &InstallOptions {
                desktop_shortcut: false,
            },
            &Silent,
        )
        .map(|_| ()),
    };
    if let Err(message) = &result {
        eprintln!("mokun-setup: {message}");
    }
    result.is_ok()
}
