//! Staging, activating and cleaning up versions.

use std::fs;
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};

use crate::layout::{write_atomic, InstallRoot, InstallState, PARTIAL_SUFFIX, RELEASE_RECORD};
use crate::manifest::{
    is_safe_relative_path, Component, FileEntry, InstalledComponent, InstalledRelease, Release,
};
use crate::progress::{Phase, Progress, ProgressEvent};
use crate::source::PackSource;
use crate::verify::HashingReader;
use crate::{InstallError, Result};

/// Report granularity: a UI repaints at most once per this many bytes.
const REPORT_STEP: u64 = 4 * 1024 * 1024;
const IO_BUFFER: usize = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StageOutcome {
    pub label: String,
    pub dir: PathBuf,
    pub reused: Vec<String>,
    pub unpacked: Vec<String>,
}

struct Reporter<'a> {
    progress: &'a dyn Progress,
    total: u64,
    done: u64,
    last: u64,
}

impl Reporter<'_> {
    fn advance(&mut self, phase: Phase, component: &str, bytes: u64) -> Result<()> {
        self.done += bytes;
        if self.done - self.last >= REPORT_STEP || self.done == self.total {
            self.emit(phase, component);
        }
        if self.progress.cancelled() {
            return Err(InstallError::Cancelled);
        }
        Ok(())
    }

    fn emit(&mut self, phase: Phase, component: &str) {
        self.last = self.done;
        self.progress.report(ProgressEvent {
            phase,
            component: component.to_string(),
            done: self.done,
            total: self.total,
        });
    }
}

/// Writes `release` into its version folder. Components whose digest matches
/// the active version are hard-linked from it; the rest are unpacked from
/// `source` with their pack digest checked. Nothing is activated.
pub fn stage_release(
    root: &InstallRoot,
    release: &Release,
    source: &dyn PackSource,
    progress: &dyn Progress,
) -> Result<StageOutcome> {
    release.validate()?;
    let label = release.label();
    let final_dir = root.version_dir(&label);
    if let Some(existing) = root.installed_release(&label)? {
        if existing.release == *release {
            return Ok(StageOutcome {
                label,
                dir: final_dir,
                reused: Vec::new(),
                unpacked: Vec::new(),
            });
        }
    }
    let partial = root.versions_dir().join(format!("{label}{PARTIAL_SUFFIX}"));
    remove_dir_if_present(&partial)?;
    fs::create_dir_all(&partial).map_err(|error| InstallError::io(&partial, error))?;

    let current = current_with_dir(root)?;
    let mut reporter = Reporter {
        progress,
        total: release.unpacked_size(),
        done: 0,
        last: 0,
    };
    let mut record = Vec::with_capacity(release.components.len());
    let (mut reused, mut unpacked) = (Vec::new(), Vec::new());
    for component in &release.components {
        let previous = current.as_ref().and_then(|(installed, dir)| {
            installed
                .files
                .iter()
                .find(|c| c.id == component.id && c.digest == component.digest)
                .map(|c| (c, dir.as_path()))
        });
        let files = match previous {
            Some((installed, dir)) => {
                match link_component(dir, &partial, installed, component, &mut reporter) {
                    Ok(files) => {
                        reused.push(component.id.clone());
                        files
                    }
                    Err(InstallError::Cancelled) => return Err(InstallError::Cancelled),
                    // A damaged or edited old copy: fall back to the pack.
                    Err(_) => {
                        unpacked.push(component.id.clone());
                        unpack_component(source, component, &partial, &mut reporter)?
                    }
                }
            }
            None => {
                unpacked.push(component.id.clone());
                unpack_component(source, component, &partial, &mut reporter)?
            }
        };
        record.push(InstalledComponent {
            id: component.id.clone(),
            digest: component.digest.clone(),
            files,
        });
    }
    if !partial.join(&release.exe).is_file() {
        return Err(InstallError::Manifest(format!(
            "release has no {}",
            release.exe
        )));
    }
    let installed = InstalledRelease {
        release: release.clone(),
        files: record,
    };
    let bytes = serde_json::to_vec(&installed).expect("record serializes");
    write_atomic(&partial.join(RELEASE_RECORD), &bytes)?;
    remove_dir_if_present(&final_dir)?;
    fs::rename(&partial, &final_dir).map_err(|error| InstallError::io(&final_dir, error))?;
    reporter.emit(Phase::Finish, "");
    Ok(StageOutcome {
        label,
        dir: final_dir,
        reused,
        unpacked,
    })
}

fn current_with_dir(root: &InstallRoot) -> Result<Option<(InstalledRelease, PathBuf)>> {
    let Some(label) = root.read_state()?.current else {
        return Ok(None);
    };
    let dir = root.version_dir(&label);
    Ok(root
        .installed_release(&label)?
        .map(|installed| (installed, dir)))
}

fn link_component(
    from: &Path,
    to: &Path,
    installed: &InstalledComponent,
    component: &Component,
    reporter: &mut Reporter,
) -> Result<Vec<FileEntry>> {
    for file in &installed.files {
        let source = from.join(&file.path);
        let target = to.join(&file.path);
        let size = fs::metadata(&source)
            .map_err(|error| InstallError::io(&source, error))?
            .len();
        if size != file.size {
            return Err(InstallError::Manifest(format!(
                "{} changed on disk",
                source.display()
            )));
        }
        create_parent(&target)?;
        if fs::hard_link(&source, &target).is_err() {
            fs::copy(&source, &target).map_err(|error| InstallError::io(&target, error))?;
        }
        reporter.advance(Phase::Reuse, &component.id, file.size)?;
    }
    Ok(installed.files.clone())
}

fn unpack_component(
    source: &dyn PackSource,
    component: &Component,
    into: &Path,
    reporter: &mut Reporter,
) -> Result<Vec<FileEntry>> {
    let pack_name = component.pack.name.clone();
    let reader = source.open(&component.pack)?;
    let mut hashing = HashingReader::new(BufReader::with_capacity(IO_BUFFER, reader));
    let mut files = Vec::with_capacity(component.file_count as usize);
    {
        let decoder = zstd::stream::read::Decoder::new(&mut hashing)
            .map_err(|error| InstallError::io(&pack_name, error))?;
        let mut archive = tar::Archive::new(decoder);
        let entries = archive
            .entries()
            .map_err(|error| InstallError::io(&pack_name, error))?;
        for entry in entries {
            let mut entry = entry.map_err(|error| InstallError::io(&pack_name, error))?;
            let path = entry
                .path()
                .map_err(|error| InstallError::io(&pack_name, error))?
                .to_string_lossy()
                .into_owned();
            if !is_safe_relative_path(&path) {
                return Err(InstallError::UnsafePath {
                    pack: pack_name,
                    path,
                });
            }
            let kind = entry.header().entry_type();
            if !kind.is_file() {
                return Err(InstallError::UnsafePath {
                    pack: pack_name,
                    path: format!("{path} ({kind:?})"),
                });
            }
            let target = into.join(&path);
            let size = write_entry(&mut entry, &target, &component.id, reporter)?;
            set_mode(&target, entry.header().mode().unwrap_or(0o644))?;
            files.push(FileEntry { path, size });
        }
    }
    let (actual, len) = hashing
        .finish()
        .map_err(|error| InstallError::io(&pack_name, error))?;
    if actual != component.pack.sha256 || len != component.pack.size {
        return Err(InstallError::PackDigest {
            name: pack_name,
            expected: component.pack.sha256.clone(),
            actual,
        });
    }
    Ok(files)
}

fn write_entry(
    entry: &mut impl Read,
    target: &Path,
    component: &str,
    reporter: &mut Reporter,
) -> Result<u64> {
    create_parent(target)?;
    let file = fs::File::create(target).map_err(|error| InstallError::io(target, error))?;
    let mut out = BufWriter::with_capacity(IO_BUFFER, file);
    let mut buf = vec![0u8; IO_BUFFER];
    let mut written = 0u64;
    loop {
        let n = entry
            .read(&mut buf)
            .map_err(|error| InstallError::io(target, error))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n])
            .map_err(|error| InstallError::io(target, error))?;
        written += n as u64;
        reporter.advance(Phase::Unpack, component, n as u64)?;
    }
    out.flush()
        .map_err(|error| InstallError::io(target, error))?;
    Ok(written)
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    let mode = if mode & 0o111 != 0 { 0o755 } else { 0o644 };
    fs::set_permissions(path, fs::Permissions::from_mode(mode))
        .map_err(|error| InstallError::io(path, error))
}

#[cfg(not(unix))]
fn set_mode(_path: &Path, _mode: u32) -> Result<()> {
    Ok(())
}

fn create_parent(path: &Path) -> Result<()> {
    match path.parent() {
        Some(parent) => fs::create_dir_all(parent).map_err(|error| InstallError::io(parent, error)),
        None => Ok(()),
    }
}

fn remove_dir_if_present(dir: &Path) -> Result<()> {
    match fs::remove_dir_all(dir) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(InstallError::io(dir, error)),
    }
}

/// Executables an install keeps at its root, swapped in from the active
/// version: the shell every shortcut points at, and the setup program
/// (uninstaller and post-update relauncher) when the release carries it.
const ROOT_EXECUTABLES: [&str; 2] = [crate::layout::STABLE_EXE, crate::layout::SETUP_EXE];

/// Makes a staged version the active one: copies its root executables to
/// their stable paths (moving running ones aside first) and flips the state.
pub fn activate(root: &InstallRoot, label: &str) -> Result<()> {
    let installed = root
        .installed_release(label)?
        .ok_or_else(|| InstallError::Manifest(format!("version {label} is not staged")))?;
    let dir = root.version_dir(label);
    swap_into_root(
        root,
        &dir.join(&installed.release.exe),
        crate::layout::STABLE_EXE,
    )?;
    let setup = dir.join(crate::layout::SETUP_EXE);
    if setup.is_file() {
        swap_into_root(root, &setup, crate::layout::SETUP_EXE)?;
    }
    let state = root.read_state()?;
    let previous = match state.current {
        Some(current) if current != label => Some(current),
        _ => state.previous,
    };
    root.write_state(&InstallState {
        current: Some(label.to_string()),
        previous,
        feed: state.feed,
    })
}

/// Brings the root executables in line with the active version: an update
/// activated by an older engine may have swapped only the shell. Files that
/// already match are left alone; returns the names it replaced.
pub fn sync_root_executables(root: &InstallRoot) -> Result<Vec<String>> {
    let Some(label) = root.read_state()?.current else {
        return Ok(Vec::new());
    };
    let dir = root.version_dir(&label);
    let mut replaced = Vec::new();
    for name in ROOT_EXECUTABLES {
        let source = dir.join(name);
        if source.is_file() && !same_bytes(&source, &root.path().join(name))? {
            swap_into_root(root, &source, name)?;
            replaced.push(name.to_string());
        }
    }
    Ok(replaced)
}

fn same_bytes(a: &Path, b: &Path) -> Result<bool> {
    let (Ok(meta_a), Ok(meta_b)) = (fs::metadata(a), fs::metadata(b)) else {
        return Ok(false);
    };
    if meta_a.len() != meta_b.len() {
        return Ok(false);
    }
    let digest = |path: &Path| -> Result<String> {
        let file = fs::File::open(path).map_err(|error| InstallError::io(path, error))?;
        crate::verify::sha256_reader(file).map_err(|error| InstallError::io(path, error))
    };
    Ok(digest(a)? == digest(b)?)
}

/// Switches back to the previous version, when one is kept.
pub fn rollback(root: &InstallRoot) -> Result<Option<String>> {
    let state = root.read_state()?;
    let Some(previous) = state.previous.clone() else {
        return Ok(None);
    };
    if root.installed_release(&previous)?.is_none() {
        return Ok(None);
    }
    activate(root, &previous)?;
    let mut after = root.read_state()?;
    after.previous = None;
    root.write_state(&after)?;
    Ok(Some(previous))
}

/// Removes versions other than the current and previous one, unfinished
/// stages and parked executables. Anything still in use stays for the next
/// run; the returned paths are what could not be removed yet.
pub fn cleanup(root: &InstallRoot) -> Result<Vec<PathBuf>> {
    let state = root.read_state()?;
    let keep: Vec<&str> = [state.current.as_deref(), state.previous.as_deref()]
        .into_iter()
        .flatten()
        .collect();
    let mut left = Vec::new();
    if let Ok(entries) = fs::read_dir(root.versions_dir()) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !keep.contains(&name.as_str()) && fs::remove_dir_all(entry.path()).is_err() {
                left.push(entry.path());
            }
        }
    }
    if let Ok(entries) = fs::read_dir(root.path()) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let parked = ROOT_EXECUTABLES.iter().any(|exe| {
                name.starts_with(&format!("{exe}.old-")) || name == format!("{exe}.new")
            });
            if parked && fs::remove_file(entry.path()).is_err() {
                left.push(entry.path());
            }
        }
    }
    Ok(left)
}

/// Copies `source` to `<root>/<name>`; an existing (possibly running) file
/// is renamed aside, which Windows allows, and restored if the swap fails.
fn swap_into_root(root: &InstallRoot, source: &Path, name: &str) -> Result<()> {
    let stable = root.path().join(name);
    let incoming = root.path().join(format!("{name}.new"));
    fs::copy(source, &incoming).map_err(|error| InstallError::io(&incoming, error))?;
    let parked = if stable.exists() {
        let parked = root.path().join(format!("{name}.old-{}", unique_suffix()));
        fs::rename(&stable, &parked).map_err(|error| InstallError::io(&stable, error))?;
        Some(parked)
    } else {
        None
    };
    if let Err(error) = fs::rename(&incoming, &stable) {
        if let Some(parked) = parked {
            let _ = fs::rename(parked, &stable);
        }
        return Err(InstallError::io(&stable, error));
    }
    Ok(())
}

fn unique_suffix() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::tests::sample_release;
    use crate::packwrite::{write_component, PackInput, PackOptions};
    use crate::progress::Silent;
    use crate::source::DirSource;

    struct Fixture {
        _tmp: tempfile::TempDir,
        src: PathBuf,
        packs: PathBuf,
        root: InstallRoot,
    }

    fn fixture() -> Fixture {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("src");
        let packs = tmp.path().join("packs");
        let root = InstallRoot::new(tmp.path().join("install"));
        Fixture {
            src,
            packs,
            root,
            _tmp: tmp,
        }
    }

    fn put(dir: &Path, path: &str, body: &str) -> PackInput {
        let source = dir.join(path);
        fs::create_dir_all(source.parent().unwrap()).unwrap();
        fs::write(&source, body).unwrap();
        PackInput {
            path: path.into(),
            source,
            executable: false,
        }
    }

    /// A two-component release: `shell` (the exe) and `deps`.
    fn release(f: &Fixture, build: u64, exe_body: &str, dep_body: &str) -> Release {
        let options = PackOptions {
            level: 3,
            threads: 1,
        };
        let base = f.src.join(build.to_string());
        let shell = write_component(
            "shell",
            vec![put(&base, "Mokun.exe", exe_body)],
            &f.packs,
            &options,
        )
        .unwrap();
        let deps = write_component(
            "deps",
            vec![
                put(&base, "runtime/node_modules/a/index.js", dep_body),
                put(&base, "runtime/b.json", "{}"),
            ],
            &f.packs,
            &options,
        )
        .unwrap();
        Release {
            build,
            components: vec![shell, deps],
            ..sample_release(build)
        }
    }

    #[test]
    fn fresh_install_unpacks_everything_and_activates() {
        let f = fixture();
        let v1 = release(&f, 1, "exe-1", "dep-1");
        let outcome = stage_release(&f.root, &v1, &DirSource::new(&f.packs), &Silent).unwrap();
        assert_eq!(outcome.unpacked, vec!["shell", "deps"]);
        activate(&f.root, &outcome.label).unwrap();
        assert_eq!(fs::read_to_string(f.root.stable_exe()).unwrap(), "exe-1");
        let dep = outcome.dir.join("runtime/node_modules/a/index.js");
        assert_eq!(fs::read_to_string(dep).unwrap(), "dep-1");
        assert_eq!(
            f.root.read_state().unwrap().current.as_deref(),
            Some("1.2.0+1")
        );
    }

    #[test]
    fn update_reuses_unchanged_components_and_keeps_the_previous_version() {
        let f = fixture();
        let source = DirSource::new(&f.packs);
        let v1 = release(&f, 1, "exe-1", "dep-same");
        activate(
            &f.root,
            &stage_release(&f.root, &v1, &source, &Silent).unwrap().label,
        )
        .unwrap();
        let v2 = release(&f, 2, "exe-2", "dep-same");
        assert_eq!(v1.component("deps"), v2.component("deps"));
        // Only the changed pack needs to exist for the update.
        fs::remove_file(f.packs.join(&v1.component("deps").unwrap().pack.name)).unwrap();
        let outcome = stage_release(&f.root, &v2, &source, &Silent).unwrap();
        assert_eq!(
            (outcome.reused, outcome.unpacked),
            (vec!["deps".to_string()], vec!["shell".to_string()])
        );
        activate(&f.root, &outcome.label).unwrap();
        let state = f.root.read_state().unwrap();
        assert_eq!(
            (state.current.as_deref(), state.previous.as_deref()),
            (Some("1.2.0+2"), Some("1.2.0+1"))
        );
        assert_eq!(fs::read_to_string(f.root.stable_exe()).unwrap(), "exe-2");
        assert_eq!(rollback(&f.root).unwrap().as_deref(), Some("1.2.0+1"));
        assert_eq!(fs::read_to_string(f.root.stable_exe()).unwrap(), "exe-1");
    }

    #[test]
    fn a_corrupt_pack_fails_and_activates_nothing() {
        let f = fixture();
        let v1 = release(&f, 1, "exe-1", "dep-1");
        let pack = f.packs.join(&v1.components[1].pack.name);
        let mut bytes = fs::read(&pack).unwrap();
        let last = bytes.len() - 5;
        bytes[last] ^= 0xff;
        fs::write(&pack, bytes).unwrap();
        let error = stage_release(&f.root, &v1, &DirSource::new(&f.packs), &Silent).unwrap_err();
        assert!(
            matches!(
                error,
                InstallError::PackDigest { .. } | InstallError::Io { .. }
            ),
            "{error:?}"
        );
        assert_eq!(f.root.read_state().unwrap().current, None);
        assert!(!f.root.version_dir(&v1.label()).exists());
    }

    #[test]
    fn cleanup_keeps_only_current_and_previous() {
        let f = fixture();
        let source = DirSource::new(&f.packs);
        for build in 1..=3 {
            let v = release(&f, build, &format!("exe-{build}"), "dep");
            activate(
                &f.root,
                &stage_release(&f.root, &v, &source, &Silent).unwrap().label,
            )
            .unwrap();
        }
        let left = cleanup(&f.root).unwrap();
        assert!(left.is_empty(), "{left:?}");
        let mut versions: Vec<String> = fs::read_dir(f.root.versions_dir())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        versions.sort();
        assert_eq!(versions, vec!["1.2.0+2", "1.2.0+3"]);
        assert!(!fs::read_dir(f.root.path()).unwrap().any(|e| e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with("Mokun.exe.old")));
    }

    #[test]
    fn activation_also_swaps_the_setup_program_when_the_release_carries_it() {
        let f = fixture();
        let options = PackOptions {
            level: 3,
            threads: 1,
        };
        let base = f.src.join("s");
        let shell = write_component(
            "shell",
            vec![
                put(&base, "Mokun.exe", "exe"),
                put(&base, "Uninstall Mokun.exe", "setup-2"),
            ],
            &f.packs,
            &options,
        )
        .unwrap();
        let release = Release {
            components: vec![shell],
            ..sample_release(2)
        };
        fs::create_dir_all(f.root.path()).unwrap();
        fs::write(f.root.setup_exe(), "setup-1").unwrap();
        let staged = stage_release(&f.root, &release, &DirSource::new(&f.packs), &Silent).unwrap();
        activate(&f.root, &staged.label).unwrap();
        assert_eq!(fs::read_to_string(f.root.setup_exe()).unwrap(), "setup-2");
        assert!(cleanup(&f.root).unwrap().is_empty());
        let leftovers = fs::read_dir(f.root.path())
            .unwrap()
            .filter(|e| {
                e.as_ref()
                    .unwrap()
                    .file_name()
                    .to_string_lossy()
                    .contains(".old-")
            })
            .count();
        assert_eq!(leftovers, 0);
    }

    #[test]
    fn sync_replaces_a_stale_setup_program_and_leaves_matching_files() {
        let f = fixture();
        let options = PackOptions {
            level: 3,
            threads: 1,
        };
        let base = f.src.join("s");
        let shell = write_component(
            "shell",
            vec![
                put(&base, "Mokun.exe", "exe"),
                put(&base, "Uninstall Mokun.exe", "setup-new"),
            ],
            &f.packs,
            &options,
        )
        .unwrap();
        let release = Release {
            components: vec![shell],
            ..sample_release(3)
        };
        let staged = stage_release(&f.root, &release, &DirSource::new(&f.packs), &Silent).unwrap();
        activate(&f.root, &staged.label).unwrap();
        fs::write(f.root.setup_exe(), "setup-old").unwrap();
        assert_eq!(
            sync_root_executables(&f.root).unwrap(),
            vec!["Uninstall Mokun.exe".to_string()]
        );
        assert_eq!(fs::read_to_string(f.root.setup_exe()).unwrap(), "setup-new");
        assert!(sync_root_executables(&f.root).unwrap().is_empty());
    }

    #[test]
    fn packs_are_deterministic() {
        let f = fixture();
        let a = release(&f, 1, "same", "same");
        let b = release(&f, 2, "same", "same");
        assert_eq!(a.components, b.components);
    }
}
