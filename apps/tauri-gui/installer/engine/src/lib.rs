//! Mokun install engine, shared by the offline installer (`mokun-setup`), the
//! release packer (`mokun-pack`) and the desktop shell's in-app updater.
//!
//! A release is a small signed manifest naming content-addressed component
//! packs (`tar` + `zstd`). An install root keeps every version in its own
//! folder under `versions/`; staging a new version hard-links each component
//! whose digest did not change from the running version and unpacks only the
//! changed packs, so an update downloads and writes what changed. Activation
//! swaps the stable `Mokun.exe` (renaming a running executable is allowed on
//! Windows) and flips `mokun-install.json`; the previous version stays on disk
//! for rollback until the next successful start.

pub mod feed;
pub mod layout;
pub mod manifest;
pub mod packwrite;
pub mod payload;
pub mod progress;
pub mod source;
pub mod stage;
pub mod verify;

pub use layout::{InstallRoot, InstallState};
pub use manifest::{Component, FileEntry, Pack, Release};
pub use progress::{Phase, Progress, ProgressEvent};
pub use source::{DirSource, EmbeddedSource, PackSource};
pub use stage::{activate, cleanup, rollback, stage_release, sync_root_executables, StageOutcome};

#[derive(Debug, thiserror::Error)]
pub enum InstallError {
    #[error("io error at {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("invalid release manifest: {0}")]
    Manifest(String),
    #[error("pack {name} is corrupt: expected sha256 {expected}, got {actual}")]
    PackDigest {
        name: String,
        expected: String,
        actual: String,
    },
    #[error("signature check failed: {0}")]
    Signature(String),
    #[error("unsafe path in pack {pack}: {path}")]
    UnsafePath { pack: String, path: String },
    #[error("installer payload missing or damaged: {0}")]
    Payload(String),
    #[error("cancelled")]
    Cancelled,
}

impl InstallError {
    pub fn io(path: impl AsRef<std::path::Path>, source: std::io::Error) -> Self {
        Self::Io {
            path: path.as_ref().display().to_string(),
            source,
        }
    }
}

pub type Result<T> = std::result::Result<T, InstallError>;
