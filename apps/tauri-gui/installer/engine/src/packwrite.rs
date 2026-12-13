//! Writing component packs (build side; tests use it too).

use std::fs::{self, File};
use std::io::BufWriter;
use std::path::{Path, PathBuf};

use crate::manifest::{is_safe_relative_path, Component, Pack};
use crate::verify::{hex, HashingReader, HashingWriter};
use crate::{InstallError, Result};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackInput {
    /// Path inside the version folder, forward slashes.
    pub path: String,
    pub source: PathBuf,
    pub executable: bool,
}

pub struct PackOptions {
    pub level: i32,
    pub threads: u32,
}

/// Folder in `out_dir` recording which pack holds which component content,
/// so a rebuild reuses the pack of every component whose files did not change.
const INDEX_DIR: &str = ".index";

/// Packs `files` into `<out_dir>/<sha256>.tar.zst`. Entries are sorted and
/// carry no timestamps or owners, so equal inputs give equal digests. A
/// component whose content digest already has a pack in `out_dir` is not
/// compressed again.
pub fn write_component(
    id: &str,
    mut files: Vec<PackInput>,
    out_dir: &Path,
    options: &PackOptions,
) -> Result<Component> {
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files.dedup_by(|a, b| a.path == b.path);
    let digest = listing_digest(&files)?;
    let index = out_dir.join(INDEX_DIR).join(format!("{id}-{digest}.json"));
    if let Some(known) = fs::read(&index)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Component>(&bytes).ok())
        .filter(|c| fs::metadata(out_dir.join(&c.pack.name)).is_ok_and(|m| m.len() == c.pack.size))
    {
        return Ok(known);
    }
    let component = pack_component(id, &files, out_dir, options)?;
    let bytes = serde_json::to_vec_pretty(&component).expect("component serializes");
    crate::layout::write_atomic(&index, &bytes)?;
    Ok(component)
}

/// The component digest (see `Component::digest`) without packing anything.
fn listing_digest(files: &[PackInput]) -> Result<String> {
    let mut listing = Sha256::new();
    for file in files {
        let reader =
            File::open(&file.source).map_err(|error| InstallError::io(&file.source, error))?;
        let (file_digest, len) = HashingReader::new(reader)
            .finish()
            .map_err(|error| InstallError::io(&file.source, error))?;
        listing.update(format!("{}\0{len}\0{file_digest}\n", file.path).as_bytes());
    }
    Ok(hex(&listing.finalize()))
}

fn pack_component(
    id: &str,
    files: &[PackInput],
    out_dir: &Path,
    options: &PackOptions,
) -> Result<Component> {
    fs::create_dir_all(out_dir).map_err(|error| InstallError::io(out_dir, error))?;
    let tmp = out_dir.join(format!(".{id}.tar.zst.tmp"));
    let out = File::create(&tmp).map_err(|error| InstallError::io(&tmp, error))?;
    let hashing = HashingWriter::new(BufWriter::with_capacity(1 << 20, out));
    let mut encoder = zstd::stream::write::Encoder::new(hashing, options.level)
        .map_err(|error| InstallError::io(&tmp, error))?;
    if options.threads > 1 {
        encoder
            .multithread(options.threads)
            .map_err(|error| InstallError::io(&tmp, error))?;
    }
    encoder
        .long_distance_matching(true)
        .map_err(|error| InstallError::io(&tmp, error))?;
    let mut builder = tar::Builder::new(encoder);
    let mut listing = Sha256::new();
    let mut unpacked = 0u64;
    for file in files {
        if !is_safe_relative_path(&file.path) {
            return Err(InstallError::UnsafePath {
                pack: id.into(),
                path: file.path.clone(),
            });
        }
        // `metadata` follows symlinks: a link is packed as the file it points at.
        let meta =
            fs::metadata(&file.source).map_err(|error| InstallError::io(&file.source, error))?;
        let mut header = tar::Header::new_gnu();
        header.set_size(meta.len());
        header.set_mode(if file.executable { 0o755 } else { 0o644 });
        header.set_mtime(0);
        header.set_uid(0);
        header.set_gid(0);
        header.set_entry_type(tar::EntryType::Regular);
        let reader =
            File::open(&file.source).map_err(|error| InstallError::io(&file.source, error))?;
        let mut hashing = HashingReader::new(reader);
        builder
            .append_data(&mut header, &file.path, &mut hashing)
            .map_err(|error| InstallError::io(&file.source, error))?;
        let (file_digest, len) = hashing
            .finish()
            .map_err(|error| InstallError::io(&file.source, error))?;
        listing.update(format!("{}\0{len}\0{file_digest}\n", file.path).as_bytes());
        unpacked += len;
    }
    let encoder = builder
        .into_inner()
        .map_err(|error| InstallError::io(&tmp, error))?;
    let hashing = encoder
        .finish()
        .map_err(|error| InstallError::io(&tmp, error))?;
    let (_, sha256, size) = hashing
        .finish()
        .map_err(|error| InstallError::io(&tmp, error))?;
    let name = format!("{sha256}.tar.zst");
    let target = out_dir.join(&name);
    if target.exists() {
        fs::remove_file(&tmp).map_err(|error| InstallError::io(&tmp, error))?;
    } else {
        fs::rename(&tmp, &target).map_err(|error| InstallError::io(&target, error))?;
    }
    Ok(Component {
        id: id.to_string(),
        digest: hex(&listing.finalize()),
        unpacked_size: unpacked,
        file_count: files.len() as u64,
        pack: Pack { name, size, sha256 },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(dir: &Path, name: &str, body: &str) -> PackInput {
        let source = dir.join(name);
        fs::write(&source, body).unwrap();
        PackInput {
            path: name.into(),
            source,
            executable: false,
        }
    }

    #[test]
    fn unchanged_content_reuses_its_pack_and_changed_content_packs_again() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("packs");
        let options = PackOptions {
            level: 3,
            threads: 1,
        };
        let first =
            write_component("deps", vec![input(dir.path(), "a.js", "a")], &out, &options).unwrap();
        let pack = out.join(&first.pack.name);
        let written = fs::metadata(&pack).unwrap().modified().unwrap();
        let again =
            write_component("deps", vec![input(dir.path(), "a.js", "a")], &out, &options).unwrap();
        assert_eq!(again, first);
        assert_eq!(fs::metadata(&pack).unwrap().modified().unwrap(), written);
        let changed =
            write_component("deps", vec![input(dir.path(), "a.js", "b")], &out, &options).unwrap();
        assert_ne!(changed.digest, first.digest);
        assert!(out.join(&changed.pack.name).is_file());
    }

    #[test]
    fn a_missing_pack_is_written_again_despite_the_index() {
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("packs");
        let options = PackOptions {
            level: 3,
            threads: 1,
        };
        let first = write_component(
            "shell",
            vec![input(dir.path(), "Mokun.exe", "x")],
            &out,
            &options,
        )
        .unwrap();
        fs::remove_file(out.join(&first.pack.name)).unwrap();
        let again = write_component(
            "shell",
            vec![input(dir.path(), "Mokun.exe", "x")],
            &out,
            &options,
        )
        .unwrap();
        assert_eq!(again, first);
        assert!(out.join(&first.pack.name).is_file());
    }
}
