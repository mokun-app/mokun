//! In-app updates for installs made by `mokun-setup` (`install_layout`).
//!
//! A background task checks the install's feed, downloads only the packs of
//! components that changed, stages the new version next to the running one
//! and activates it, so the next start runs it. "Restart" hands the relaunch
//! to the install's setup program, which waits for this process to quit.
//! A Tauri bundle (no install root), a missing feed or a build without a
//! release key reports `unsupported` and never touches the network.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use mokun_install::feed::{join_url, plan_update, pointer_file, UpdatePlan};
use mokun_install::manifest::{FeedPointer, InstalledRelease, Pack, Release};
use mokun_install::verify::{decode_public_key, HashingReader};
use mokun_install::{
    activate, cleanup, stage_release, sync_root_executables, DirSource, InstallRoot,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

use crate::install_layout;

pub const UPDATE_EVENT: &str = "mokun://app-update";
/// Baked in by the release build; without it updates are off.
const RELEASE_PUBLIC_KEY: Option<&str> = option_env!("MOKUN_RELEASE_PUBLIC_KEY");
/// Wait before the first check, so it never competes with startup.
const FIRST_CHECK_DELAY: Duration = Duration::from_secs(45);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum UpdateStatus {
    Unsupported,
    Idle,
    Checking,
    UpToDate,
    #[serde(rename_all = "camelCase")]
    Downloading {
        version: String,
        done: u64,
        total: u64,
    },
    /// Staged and active: the next start runs `version`.
    #[serde(rename_all = "camelCase")]
    Ready {
        version: String,
        /// The release's Markdown changelog, when its manifest carries one.
        notes: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Failed {
        message: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReport {
    /// Version of this running process ("" for a Tauri bundle).
    pub current: String,
    pub status: UpdateStatus,
}

pub struct AppUpdater {
    status: Mutex<UpdateStatus>,
    running: Option<InstalledRelease>,
    busy: tokio::sync::Mutex<()>,
}

/// Whether this process can update itself (engine install, feed, release key).
pub fn supported() -> bool {
    context().is_some() && running_release().is_some()
}

impl Default for AppUpdater {
    fn default() -> Self {
        let running = running_release();
        let status = if context().is_some() && running.is_some() {
            UpdateStatus::Idle
        } else {
            UpdateStatus::Unsupported
        };
        Self {
            status: Mutex::new(status),
            running,
            busy: tokio::sync::Mutex::new(()),
        }
    }
}

struct Context {
    root: InstallRoot,
    feed: String,
    key: Vec<u8>,
}

fn context() -> Option<Context> {
    let key = decode_public_key(RELEASE_PUBLIC_KEY.filter(|k| !k.is_empty())?).ok()?;
    let root = install_layout::install_root()?;
    let feed = root.read_state().ok()?.feed.filter(|f| !f.is_empty())?;
    Some(Context { root, feed, key })
}

/// The record of the version this process runs from.
fn running_release() -> Option<InstalledRelease> {
    let dir = install_layout::version_dir_for(&std::env::current_exe().ok()?)?;
    let root = install_layout::install_root()?;
    root.installed_release(&dir.file_name()?.to_string_lossy())
        .ok()
        .flatten()
}

impl AppUpdater {
    pub fn report(&self) -> UpdateReport {
        UpdateReport {
            current: self
                .running
                .as_ref()
                .map(|r| r.release.version.clone())
                .unwrap_or_default(),
            status: self
                .status
                .lock()
                .map(|s| s.clone())
                .unwrap_or(UpdateStatus::Unsupported),
        }
    }

    fn set(&self, app: &AppHandle, status: UpdateStatus) {
        if let Ok(mut current) = self.status.lock() {
            *current = status;
        }
        let _ = app.emit(UPDATE_EVENT, self.report());
    }
}

/// Tidies an engine install (root executables in line with the active
/// version, old versions removed) and starts the background check loop when
/// this copy can update itself.
pub fn start(app: &AppHandle) {
    if let Some(root) = install_layout::install_root() {
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = sync_root_executables(&root) {
                eprintln!("[update] root executables: {error}");
            }
            let _ = cleanup(&root);
        });
    }
    if context().is_none() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_DELAY).await;
        loop {
            check_and_stage(&app).await;
            tokio::time::sleep(CHECK_INTERVAL).await;
        }
    });
}

/// One full round: check, download, stage, activate. Concurrent calls wait.
pub async fn check_and_stage(app: &AppHandle) {
    let updater = app.state::<AppUpdater>();
    let Ok(_guard) = updater.busy.try_lock() else {
        return;
    };
    let (Some(ctx), Some(running)) = (context(), updater.running.clone()) else {
        return;
    };
    if matches!(updater.report().status, UpdateStatus::Ready { .. }) {
        return;
    }
    updater.set(app, UpdateStatus::Checking);
    let status = match run(app, &ctx, &running).await {
        Ok(Some(ready)) => ready,
        Ok(None) => UpdateStatus::UpToDate,
        Err(message) => {
            eprintln!("[update] {message}");
            UpdateStatus::Failed { message }
        }
    };
    updater.set(app, status);
}

async fn run(
    app: &AppHandle,
    ctx: &Context,
    running: &InstalledRelease,
) -> Result<Option<UpdateStatus>, String> {
    // An update staged by an earlier round (or another window) is already active.
    if let Some(active) = ctx.root.current_release().map_err(|e| e.to_string())? {
        if active.release.build > running.release.build {
            return Ok(Some(ready_status(&active.release, &running.release)));
        }
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60 * 30))
        .build()
        .map_err(|e| e.to_string())?;
    let pointer_name = pointer_file(&running.release.target);
    let pointer: FeedPointer =
        serde_json::from_slice(&fetch(&client, &join_url(&ctx.feed, &pointer_name)).await?)
            .map_err(|e| format!("{pointer_name}: {e}"))?;
    if pointer.build <= running.release.build {
        return Ok(None);
    }
    let manifest = fetch(&client, &join_url(&ctx.feed, &pointer.manifest)).await?;
    let signature =
        String::from_utf8(fetch(&client, &join_url(&ctx.feed, &pointer.signature)).await?)
            .map_err(|e| e.to_string())?;
    let Some(plan) = plan_update(running, &pointer, &manifest, &signature, &ctx.key)
        .map_err(|e| e.to_string())?
    else {
        return Ok(None);
    };
    let downloads = ctx.root.downloads_dir();
    fs::create_dir_all(&downloads).map_err(|e| format!("{}: {e}", downloads.display()))?;
    download_packs(app, &client, ctx, &plan, &downloads).await?;
    let root = ctx.root.clone();
    let release = plan.release.clone();
    let label = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let staged = stage_release(
            &root,
            &release,
            &DirSource::new(&downloads),
            &mokun_install::progress::Silent,
        )
        .map_err(|e| e.to_string())?;
        activate(&root, &staged.label).map_err(|e| e.to_string())?;
        let _ = fs::remove_dir_all(&downloads);
        Ok(staged.label)
    })
    .await
    .map_err(|e| e.to_string())??;
    eprintln!(
        "[update] activated {label} ({} downloaded)",
        plan.download_size()
    );
    Ok(Some(ready_status(&plan.release, &running.release)))
}

/// A staged release as the UI shows it: version label plus the manifest's notes.
pub(crate) fn ready_status(next: &Release, running: &Release) -> UpdateStatus {
    UpdateStatus::Ready {
        version: shown_version(next, running),
        notes: next.notes.clone(),
    }
}

/// The version people see: the build number joins it when only the build differs.
pub fn shown_version(next: &Release, running: &Release) -> String {
    if next.version == running.version {
        format!("{} ({})", next.version, next.build)
    } else {
        next.version.clone()
    }
}

async fn fetch(client: &reqwest::Client, url: &str) -> Result<Vec<u8>, String> {
    let response = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("{url}: {e}"))?;
    response
        .bytes()
        .await
        .map(|b| b.to_vec())
        .map_err(|e| format!("{url}: {e}"))
}

async fn download_packs(
    app: &AppHandle,
    client: &reqwest::Client,
    ctx: &Context,
    plan: &UpdatePlan,
    dir: &Path,
) -> Result<(), String> {
    let updater = app.state::<AppUpdater>();
    let total = plan.download_size();
    let version = updater.running.as_ref().map_or_else(
        || plan.release.version.clone(),
        |running| shown_version(&plan.release, &running.release),
    );
    let mut done = 0u64;
    for pack in &plan.packs {
        let target = dir.join(&pack.name);
        if !pack_is_complete(&target, pack) {
            let url = join_url(&ctx.feed, &pack.name);
            download_pack(client, &url, &target, pack, |bytes| {
                done += bytes;
                updater.set(
                    app,
                    UpdateStatus::Downloading {
                        version: version.clone(),
                        done,
                        total,
                    },
                );
            })
            .await?;
        } else {
            done += pack.size;
        }
    }
    Ok(())
}

fn pack_is_complete(path: &Path, pack: &Pack) -> bool {
    let Ok(file) = fs::File::open(path) else {
        return false;
    };
    HashingReader::new(file)
        .finish()
        .is_ok_and(|(sha, len)| sha == pack.sha256 && len == pack.size)
}

/// Streams one pack into `<name>.part`, then renames it once its sha256
/// matches the signed manifest.
async fn download_pack(
    client: &reqwest::Client,
    url: &str,
    target: &Path,
    pack: &Pack,
    mut progress: impl FnMut(u64),
) -> Result<(), String> {
    let part: PathBuf = target.with_extension("part");
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("{url}: {e}"))?;
    let mut file = fs::File::create(&part).map_err(|e| format!("{}: {e}", part.display()))?;
    let mut hasher = Sha256::new();
    let mut since_report = 0u64;
    while let Some(chunk) = response.chunk().await.map_err(|e| format!("{url}: {e}"))? {
        file.write_all(&chunk)
            .map_err(|e| format!("{}: {e}", part.display()))?;
        hasher.update(&chunk);
        since_report += chunk.len() as u64;
        if since_report >= 1 << 20 {
            progress(since_report);
            since_report = 0;
        }
    }
    progress(since_report);
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    let digest = mokun_install::verify::hex(&hasher.finalize());
    if digest != pack.sha256 {
        let _ = fs::remove_file(&part);
        return Err(format!(
            "{url}: sha256 {digest}, manifest says {}",
            pack.sha256
        ));
    }
    fs::rename(&part, target).map_err(|e| format!("{}: {e}", target.display()))
}

#[tauri::command]
pub fn app_update_status(updater: tauri::State<'_, AppUpdater>) -> UpdateReport {
    updater.report()
}

#[tauri::command]
pub async fn app_update_check(app: AppHandle) -> UpdateReport {
    check_and_stage(&app).await;
    app.state::<AppUpdater>().report()
}

/// Restarts into the staged version, after the unsaved-edits question when one is due.
#[tauri::command]
pub fn app_update_restart(app: AppHandle) -> Result<(), String> {
    if crate::tray::ask_before_restart(&app) {
        return Ok(());
    }
    relaunch(&app)
}

/// Quits and lets the install's setup program start the new version.
pub(crate) fn relaunch(app: &AppHandle) -> Result<(), String> {
    let root = install_layout::install_root().ok_or("not an installed copy of Mokun")?;
    std::process::Command::new(root.setup_exe())
        .arg("--relaunch-after")
        .arg(std::process::id().to_string())
        .arg("--root")
        .arg(root.path())
        .spawn()
        .map_err(|e| format!("{}: {e}", root.setup_exe().display()))?;
    app.exit(0);
    Ok(())
}
