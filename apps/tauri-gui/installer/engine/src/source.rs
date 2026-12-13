//! Where packs come from: a feed folder on disk (also the download cache of
//! the in-app updater) or the payload appended to the installer itself.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use crate::manifest::Pack;
use crate::payload::PayloadIndex;
use crate::{InstallError, Result};

pub trait PackSource: Sync {
    /// A reader over exactly the pack's compressed bytes. The caller verifies
    /// the sha256 while it reads.
    fn open(&self, pack: &Pack) -> Result<Box<dyn Read + Send>>;
}

/// Packs as files named by their digest in one folder (`<feed>/packs`).
pub struct DirSource {
    dir: PathBuf,
}

impl DirSource {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn path_of(&self, pack: &Pack) -> PathBuf {
        self.dir.join(&pack.name)
    }
}

impl PackSource for DirSource {
    fn open(&self, pack: &Pack) -> Result<Box<dyn Read + Send>> {
        let path = self.path_of(pack);
        let file = File::open(&path).map_err(|error| InstallError::io(&path, error))?;
        Ok(Box::new(file.take(pack.size)))
    }
}

/// Packs inside the installer executable's payload.
pub struct EmbeddedSource {
    file: PathBuf,
    offsets: HashMap<String, (u64, u64)>,
}

impl EmbeddedSource {
    pub fn new(file: impl AsRef<Path>, index: &PayloadIndex) -> Self {
        Self {
            file: file.as_ref().to_path_buf(),
            offsets: index
                .packs
                .iter()
                .map(|(name, offset, size)| (name.clone(), (*offset, *size)))
                .collect(),
        }
    }
}

impl PackSource for EmbeddedSource {
    fn open(&self, pack: &Pack) -> Result<Box<dyn Read + Send>> {
        let (offset, size) = *self.offsets.get(&pack.name).ok_or_else(|| {
            InstallError::Payload(format!("pack {} is not in the installer", pack.name))
        })?;
        if size != pack.size {
            return Err(InstallError::Payload(format!(
                "pack {} has the wrong size",
                pack.name
            )));
        }
        let mut file =
            File::open(&self.file).map_err(|error| InstallError::io(&self.file, error))?;
        file.seek(SeekFrom::Start(offset))
            .map_err(|error| InstallError::io(&self.file, error))?;
        Ok(Box::new(file.take(size)))
    }
}
