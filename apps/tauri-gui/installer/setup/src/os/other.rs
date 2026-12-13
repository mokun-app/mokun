//! Development stand-ins: no shortcuts, registry or process control.

use std::path::Path;

use mokun_install::{InstallRoot, Release};
use tao::window::{Window, WindowBuilder};

use crate::jobs::InstallOptions;
use crate::Mode;

pub fn fatal(message: &str, _silent: bool) {
    eprintln!("mokun-setup: {message}");
}

pub fn relaunch_from_temp(_exe: &Path, _root: &Path, _args: &[String]) -> std::io::Result<()> {
    Err(std::io::Error::other("uninstall relaunch is Windows-only"))
}

pub fn remove_legacy_install() {}

pub fn app_running(_root: &Path) -> bool {
    false
}

pub fn stop_app(_root: &Path) {}

pub fn integrate(
    _root: &InstallRoot,
    _release: &Release,
    _setup_exe: &Path,
    _payload_start: u64,
    _options: &InstallOptions,
) -> Result<(), String> {
    Ok(())
}

pub fn disintegrate(_root: &InstallRoot) {}

pub fn remove_user_data() {}

pub fn schedule_self_delete(_exe: &Path) {}

pub fn prefers_dark() -> bool {
    false
}

pub fn decorate(builder: WindowBuilder) -> WindowBuilder {
    builder
}

pub fn round_corners(_window: &Window) {}

pub fn wait_for_exit(_pid: u32) {}

pub fn launch(exe: &Path) {
    eprintln!("mokun-setup: would launch {}", exe.display());
}

pub fn confirm_fallback(_mode: Mode, reason: &str) -> bool {
    eprintln!("mokun-setup: no window ({reason}); running headless");
    true
}

pub fn report_fallback(_mode: Mode, ok: bool) {
    eprintln!("mokun-setup: {}", if ok { "done" } else { "failed" });
}
