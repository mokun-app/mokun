//! The release manifest: what one build of the app consists of.
//!
//! The manifest stays small on purpose (it is fetched on every update check):
//! it names components, their content digests and their packs, never the
//! file lists. Each install records its own file lists next to the version
//! (`InstalledRelease`), which is all the hard-link step needs.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::{InstallError, Result};

pub const SCHEMA: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub schema: u32,
    pub product: String,
    /// The app's semantic version, shown to people.
    pub version: String,
    /// Monotonic build number; ordering between releases uses only this.
    pub build: u64,
    pub commit: String,
    /// Rust target triple the release was built for.
    pub target: String,
    /// The shell executable, relative to the version folder.
    pub exe: String,
    pub components: Vec<Component>,
    /// What changed, as Markdown. Lives in the signed manifest and is recorded
    /// with the install, so a staged update still has it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Component {
    pub id: String,
    /// sha256 over the component's sorted `path\0size\0sha256\n` lines: equal
    /// digests mean byte-identical files, whatever the pack compression did.
    pub digest: String,
    pub unpacked_size: u64,
    pub file_count: u64,
    pub pack: Pack,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pack {
    /// File name in the feed's `packs/` folder: `<sha256>.tar.zst`.
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub path: String,
    pub size: u64,
}

/// What an install recorded about one version: the release plus the files
/// each component unpacked to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledRelease {
    pub release: Release,
    pub files: Vec<InstalledComponent>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledComponent {
    pub id: String,
    pub digest: String,
    pub files: Vec<FileEntry>,
}

/// The feed's entry point (`latest.json`). Unsigned: it only points at a
/// manifest, and the manifest's own signature is what the client trusts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPointer {
    pub schema: u32,
    pub version: String,
    pub build: u64,
    /// Manifest path relative to the feed root.
    pub manifest: String,
    /// Detached signature path relative to the feed root.
    pub signature: String,
    pub download_size_full: u64,
}

impl Release {
    /// Folder name under `versions/`: readable and unique per build.
    pub fn label(&self) -> String {
        format!("{}+{}", self.version, self.build)
    }

    pub fn unpacked_size(&self) -> u64 {
        self.components.iter().map(|c| c.unpacked_size).sum()
    }

    pub fn pack_size(&self) -> u64 {
        self.components.iter().map(|c| c.pack.size).sum()
    }

    pub fn component(&self, id: &str) -> Option<&Component> {
        self.components.iter().find(|c| c.id == id)
    }

    pub fn parse(bytes: &[u8]) -> Result<Self> {
        let release: Self = serde_json::from_slice(bytes)
            .map_err(|error| InstallError::Manifest(error.to_string()))?;
        release.validate()?;
        Ok(release)
    }

    pub fn validate(&self) -> Result<()> {
        let fail = |message: String| Err(InstallError::Manifest(message));
        if self.schema != SCHEMA {
            return fail(format!("schema {} (expected {SCHEMA})", self.schema));
        }
        if !is_safe_relative_path(&self.exe) {
            return fail(format!("unsafe exe path {}", self.exe));
        }
        if self.components.is_empty() {
            return fail("no components".into());
        }
        let mut ids = HashSet::new();
        for component in &self.components {
            if !is_safe_name(&component.id) || !ids.insert(component.id.as_str()) {
                return fail(format!("bad or duplicate component id {}", component.id));
            }
            if !is_hex_digest(&component.digest) || !is_hex_digest(&component.pack.sha256) {
                return fail(format!("component {} has a malformed digest", component.id));
            }
            if component.pack.name != format!("{}.tar.zst", component.pack.sha256) {
                return fail(format!(
                    "pack name of {} is not content-addressed",
                    component.id
                ));
            }
        }
        Ok(())
    }
}

/// A pack-relative path: forward slashes, no root, no drive, no `.`/`..`,
/// no characters Windows reads as a stream or device separator.
pub fn is_safe_relative_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && !path.contains(':')
        && !path.contains('\0')
        && path
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

fn is_safe_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn is_hex_digest(value: &str) -> bool {
    value.len() == 64 && value.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    fn digest(seed: char) -> String {
        std::iter::repeat_n(seed, 64).collect()
    }

    pub(crate) fn sample_release(build: u64) -> Release {
        Release {
            schema: SCHEMA,
            product: "Mokun".into(),
            version: "1.2.0".into(),
            build,
            commit: "abc1234".into(),
            target: "aarch64-pc-windows-msvc".into(),
            exe: "Mokun.exe".into(),
            components: vec![Component {
                id: "shell".into(),
                digest: digest('a'),
                unpacked_size: 10,
                file_count: 1,
                pack: Pack {
                    name: format!("{}.tar.zst", digest('b')),
                    size: 5,
                    sha256: digest('b'),
                },
            }],
            notes: None,
        }
    }

    #[test]
    fn parses_a_manifest_written_before_notes_existed() {
        let mut value = serde_json::to_value(sample_release(7)).unwrap();
        assert!(value.as_object_mut().unwrap().remove("notes").is_none());
        let release = Release::parse(&serde_json::to_vec(&value).unwrap()).unwrap();
        assert_eq!(release.notes, None);
    }

    #[test]
    fn notes_round_trip_and_stay_out_of_a_release_without_them() {
        let mut release = sample_release(7);
        assert!(!String::from_utf8(serde_json::to_vec(&release).unwrap())
            .unwrap()
            .contains("notes"));
        release.notes = Some("## Fixed\n\n- A thing".into());
        let bytes = serde_json::to_vec(&release).unwrap();
        assert_eq!(Release::parse(&bytes).unwrap().notes, release.notes);
    }

    #[test]
    fn accepts_a_well_formed_release() {
        let release = sample_release(7);
        let bytes = serde_json::to_vec(&release).unwrap();
        assert_eq!(Release::parse(&bytes).unwrap(), release);
        assert_eq!(release.label(), "1.2.0+7");
    }

    #[test]
    fn rejects_a_pack_name_that_is_not_its_digest() {
        let mut release = sample_release(7);
        release.components[0].pack.name = "evil.tar.zst".into();
        assert!(release.validate().is_err());
    }

    #[test]
    fn rejects_duplicate_component_ids() {
        let mut release = sample_release(7);
        release.components.push(release.components[0].clone());
        assert!(release.validate().is_err());
    }

    #[test]
    fn path_safety_rejects_escapes_and_windows_specials() {
        for bad in [
            "",
            "/abs",
            "a/../b",
            "./a",
            "a//b",
            "C:/x",
            "a\\b",
            "file.txt:stream",
            "a/",
        ] {
            assert!(!is_safe_relative_path(bad), "{bad:?} must be rejected");
        }
        for good in ["Mokun.exe", "runtime/node_modules/x/index.js", "a b/c.d"] {
            assert!(is_safe_relative_path(good), "{good:?} must be accepted");
        }
    }
}
