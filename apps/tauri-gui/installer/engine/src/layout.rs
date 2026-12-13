//! The install root on disk.
//!
//! ```text
//! <root>/Mokun.exe              copy of the active version's shell; the path
//!                               every shortcut, protocol and autostart entry uses
//! <root>/mokun-install.json     InstallState (which version is active)
//! <root>/versions/<label>/      one folder per version: shell + resources
//! <root>/versions/<label>/.mokun-release.json   InstalledRelease
//! <root>/downloads/             in-app updater pack cache
//! ```

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::manifest::InstalledRelease;
use crate::{InstallError, Result};

pub const STATE_FILE: &str = "mokun-install.json";
pub const VERSIONS_DIR: &str = "versions";
pub const DOWNLOADS_DIR: &str = "downloads";
pub const RELEASE_RECORD: &str = ".mokun-release.json";
pub const STABLE_EXE: &str = "Mokun.exe";
/// The setup program without payload: uninstaller and post-update relauncher.
pub const SETUP_EXE: &str = "Uninstall Mokun.exe";
/// Suffix of a version folder still being written; never activated.
pub const PARTIAL_SUFFIX: &str = ".partial";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallState {
    /// Label of the active version folder.
    pub current: Option<String>,
    /// The version before it, kept for rollback.
    pub previous: Option<String>,
    /// Update feed base URL; `None` disables update checks.
    #[serde(default)]
    pub feed: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstallRoot {
    root: PathBuf,
}

impl InstallRoot {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    /// Per-user location, no elevation: `%LOCALAPPDATA%\Programs\Mokun`.
    pub fn default_location() -> Option<Self> {
        dirs::data_local_dir().map(|dir| Self::new(dir.join("Programs").join("Mokun")))
    }

    /// The root a running shell belongs to, when it was installed by the
    /// engine: the stable exe sits next to the state file.
    pub fn of_executable(exe: &Path) -> Option<Self> {
        let dir = exe.parent()?;
        if dir.join(STATE_FILE).is_file() {
            return Some(Self::new(dir));
        }
        // Started from inside a version folder (rollback copy, debugging).
        let versions = dir.parent()?;
        let root = versions.parent()?;
        (versions.file_name()? == VERSIONS_DIR && root.join(STATE_FILE).is_file())
            .then(|| Self::new(root))
    }

    pub fn path(&self) -> &Path {
        &self.root
    }

    pub fn stable_exe(&self) -> PathBuf {
        self.root.join(STABLE_EXE)
    }

    pub fn setup_exe(&self) -> PathBuf {
        self.root.join(SETUP_EXE)
    }

    pub fn versions_dir(&self) -> PathBuf {
        self.root.join(VERSIONS_DIR)
    }

    pub fn downloads_dir(&self) -> PathBuf {
        self.root.join(DOWNLOADS_DIR)
    }

    pub fn version_dir(&self, label: &str) -> PathBuf {
        self.versions_dir().join(label)
    }

    pub fn is_installed(&self) -> bool {
        self.root.join(STATE_FILE).is_file()
    }

    pub fn read_state(&self) -> Result<InstallState> {
        let path = self.root.join(STATE_FILE);
        match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|error| InstallError::Manifest(format!("{}: {error}", path.display()))),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                Ok(InstallState::default())
            }
            Err(error) => Err(InstallError::io(&path, error)),
        }
    }

    /// Writes the state through a temp file + rename, so a crash leaves
    /// either the old or the new state, never half of one.
    pub fn write_state(&self, state: &InstallState) -> Result<()> {
        let bytes = serde_json::to_vec_pretty(state).expect("state serializes");
        write_atomic(&self.root.join(STATE_FILE), &bytes)
    }

    pub fn installed_release(&self, label: &str) -> Result<Option<InstalledRelease>> {
        let path = self.version_dir(label).join(RELEASE_RECORD);
        match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map(Some)
                .map_err(|error| InstallError::Manifest(format!("{}: {error}", path.display()))),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(InstallError::io(&path, error)),
        }
    }

    /// The active version's record, when there is one.
    pub fn current_release(&self) -> Result<Option<InstalledRelease>> {
        match self.read_state()?.current {
            Some(label) => self.installed_release(&label),
            None => Ok(None),
        }
    }
}

pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(parent).map_err(|error| InstallError::io(parent, error))?;
    let tmp = path.with_extension("tmp");
    let mut file = fs::File::create(&tmp).map_err(|error| InstallError::io(&tmp, error))?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|error| InstallError::io(&tmp, error))?;
    drop(file);
    fs::rename(&tmp, path).map_err(|error| InstallError::io(path, error))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_state_reads_as_empty_and_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let root = InstallRoot::new(dir.path());
        assert_eq!(root.read_state().unwrap(), InstallState::default());
        let state = InstallState {
            current: Some("1.0.0+2".into()),
            previous: Some("1.0.0+1".into()),
            feed: Some("https://updates.example.test/mokun".into()),
        };
        root.write_state(&state).unwrap();
        assert_eq!(root.read_state().unwrap(), state);
        assert!(root.is_installed());
    }

    #[test]
    fn finds_the_root_from_the_stable_exe_and_from_a_version_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = InstallRoot::new(dir.path());
        root.write_state(&InstallState::default()).unwrap();
        assert_eq!(
            InstallRoot::of_executable(&root.stable_exe()),
            Some(root.clone())
        );
        let inner = root.version_dir("1.0.0+1").join("Mokun.exe");
        assert_eq!(InstallRoot::of_executable(&inner), Some(root.clone()));
        assert_eq!(
            InstallRoot::of_executable(&dir.path().join("x").join("Mokun.exe")),
            None
        );
    }
}
