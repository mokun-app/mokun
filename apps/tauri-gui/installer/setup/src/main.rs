//! `mokun-setup`: the offline installer, updater and uninstaller for Windows.
//!
//! One executable, three modes, chosen from what it finds:
//! - a payload is appended and Mokun is not installed → install;
//! - a payload is appended and Mokun is installed → update in place
//!   (unchanged components are hard-linked, settings and chats untouched);
//! - `--uninstall` → remove (the copy in the install root relaunches itself
//!   from `%TEMP%` first, since a running executable cannot delete its folder).
//!
//! `--silent` runs the same job without a window and reports through the exit
//! code (0 ok, 1 failed), for managed deployment and scripted tests.
//! `--relaunch-after <pid>` waits for the app to quit and starts the active
//! version again: the in-app updater's "Restart" (the app cannot start its
//! successor itself while its single-instance lock is held).

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod jobs;
mod os;
mod window;

use std::path::PathBuf;

use mokun_install::manifest::Release;
use mokun_install::payload::{read_payload, PayloadIndex};
use mokun_install::InstallRoot;

/// Release public key (base64 ed25519) baked in at build time. When set, an
/// unsigned or wrongly signed payload is refused.
pub const RELEASE_PUBLIC_KEY: Option<&str> = option_env!("MOKUN_RELEASE_PUBLIC_KEY");
/// Update feed written into a fresh install's state; empty disables updates.
pub const UPDATE_FEED: Option<&str> = option_env!("MOKUN_UPDATE_FEED");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Install,
    Update,
    Uninstall,
}

pub struct Plan {
    pub mode: Mode,
    pub root: InstallRoot,
    pub exe: PathBuf,
    pub payload: Option<(PayloadIndex, Release)>,
    pub installed: Option<Release>,
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let silent = args.iter().any(|a| a == "--silent");
    if let Some(pid) = flag(&args, "--relaunch-after").and_then(|p| p.to_str()?.parse::<u32>().ok())
    {
        os::wait_for_exit(pid);
        if let Some(root) = flag(&args, "--root")
            .map(InstallRoot::new)
            .or_else(InstallRoot::default_location)
        {
            os::launch(&root.stable_exe());
        }
        return;
    }
    let plan = match make_plan(&args) {
        Ok(Some(plan)) => plan,
        Ok(None) => return,
        Err(message) => {
            os::fatal(&message, silent);
            std::process::exit(1);
        }
    };
    if silent {
        let ok = jobs::run_headless(&plan, args.iter().any(|a| a == "--remove-data"));
        std::process::exit(if ok { 0 } else { 1 });
    }
    window::run(plan);
}

fn make_plan(args: &[String]) -> Result<Option<Plan>, String> {
    let exe = std::env::current_exe().map_err(|e| format!("cannot locate the installer: {e}"))?;
    let root = flag(args, "--root")
        .map(InstallRoot::new)
        .or_else(InstallRoot::default_location)
        .ok_or("no per-user program folder on this system")?;
    let installed = root.current_release().ok().flatten().map(|r| r.release);

    if args.iter().any(|a| a == "--uninstall") {
        if !args.iter().any(|a| a == "--relocated") && exe.starts_with(root.path()) {
            os::relaunch_from_temp(&exe, root.path(), args)
                .map_err(|e| format!("cannot start the uninstaller: {e}"))?;
            return Ok(None);
        }
        return Ok(Some(Plan {
            mode: Mode::Uninstall,
            root,
            exe,
            payload: None,
            installed,
        }));
    }

    let index = read_payload(&exe)
        .map_err(|e| e.to_string())?
        .ok_or("this setup file carries no Mokun release – download the full installer")?;
    let release = Release::parse(&index.manifest).map_err(|e| e.to_string())?;
    if let Some(key) = RELEASE_PUBLIC_KEY.filter(|k| !k.is_empty()) {
        let key = mokun_install::verify::decode_public_key(key).map_err(|e| e.to_string())?;
        let signature = index
            .signature
            .as_deref()
            .ok_or("the release in this installer is not signed")?;
        mokun_install::verify::verify_signature(&key, &index.manifest, signature)
            .map_err(|e| e.to_string())?;
    }
    if let Some(message) = installed
        .as_ref()
        .and_then(|i| refuse_downgrade(i, &release))
    {
        return Err(message);
    }
    let mode = if installed.is_some() {
        Mode::Update
    } else {
        Mode::Install
    };
    Ok(Some(Plan {
        mode,
        root,
        exe,
        payload: Some((index, release)),
        installed,
    }))
}

/// A newer runtime may already have migrated chats and settings that an
/// older one cannot read; the in-app rollback is the way back, not this.
fn refuse_downgrade(installed: &Release, offered: &Release) -> Option<String> {
    (installed.build > offered.build).then(|| {
        format!(
            "Mokun {} (build {}) is already installed, which is newer than this installer (build {}). Nothing was changed.",
            installed.version, installed.build, offered.build
        )
    })
}

fn flag(args: &[String], name: &str) -> Option<PathBuf> {
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1))
        .map(PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(build: u64) -> Release {
        Release {
            schema: 1,
            product: "Mokun".into(),
            version: "0.1.0".into(),
            build,
            commit: "abc".into(),
            target: "aarch64-pc-windows-msvc".into(),
            exe: "Mokun.exe".into(),
            components: vec![],
            notes: None,
        }
    }

    #[test]
    fn an_older_installer_never_replaces_a_newer_install() {
        assert!(refuse_downgrade(&release(5055), &release(5053)).is_some());
        assert!(refuse_downgrade(&release(5055), &release(5055)).is_none());
        assert!(refuse_downgrade(&release(5053), &release(5055)).is_none());
    }
}
