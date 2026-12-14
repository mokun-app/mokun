//! Deciding what an update needs from a feed (the network calls stay with
//! the caller; this is the trust and diff logic).

use crate::manifest::{FeedPointer, InstalledRelease, Pack, Release};
use crate::verify::verify_signature;
use crate::{InstallError, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdatePlan {
    pub release: Release,
    /// Packs of the components that changed; everything else is reused.
    pub packs: Vec<Pack>,
}

impl UpdatePlan {
    pub fn download_size(&self) -> u64 {
        self.packs.iter().map(|p| p.size).sum()
    }
}

/// True when the feed announces a build newer than `installed`.
pub fn is_newer(pointer: &FeedPointer, installed: &Release) -> bool {
    pointer.build > installed.build
}

/// Verifies the manifest against the release key and returns what to fetch.
/// A manifest for another target, an older build, or one whose build does not
/// match its pointer is refused (no downgrade, no cross-platform payloads).
pub fn plan_update(
    installed: &InstalledRelease,
    pointer: &FeedPointer,
    manifest: &[u8],
    signature: &str,
    public_key: &[u8],
) -> Result<Option<UpdatePlan>> {
    if !is_newer(pointer, &installed.release) {
        return Ok(None);
    }
    verify_signature(public_key, manifest, signature)?;
    let release = Release::parse(manifest)?;
    if release.build != pointer.build {
        return Err(InstallError::Manifest(format!(
            "feed points at build {}, manifest is build {}",
            pointer.build, release.build
        )));
    }
    if release.target != installed.release.target {
        return Err(InstallError::Manifest(format!(
            "release is for {}, this install is {}",
            release.target, installed.release.target
        )));
    }
    let packs = release
        .components
        .iter()
        .filter(|c| {
            !installed
                .files
                .iter()
                .any(|have| have.id == c.id && have.digest == c.digest)
        })
        .map(|c| c.pack.clone())
        .collect();
    Ok(Some(UpdatePlan { release, packs }))
}

/// The pointer file of one target's feed: a GitHub release has no folders and
/// one `latest.json` per release, so each target names its own. Keep in step
/// with `scripts/release/windows-feed-assets.mjs`.
pub fn pointer_file(target: &str) -> String {
    format!("latest-{target}.json")
}

/// `base` + `/` + `relative`, without doubling or dropping the slash.
pub fn join_url(base: &str, relative: &str) -> String {
    format!(
        "{}/{}",
        base.trim_end_matches('/'),
        relative.trim_start_matches('/')
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::tests::sample_release;
    use crate::manifest::{Component, InstalledComponent};
    use base64::Engine;
    use ring::rand::SystemRandom;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    fn component(id: &str, seed: char) -> Component {
        let hex: String = std::iter::repeat_n(seed, 64).collect();
        Component {
            id: id.into(),
            digest: hex.clone(),
            unpacked_size: 100,
            file_count: 1,
            pack: Pack {
                name: format!("{hex}.tar.zst"),
                size: 40,
                sha256: hex,
            },
        }
    }

    fn installed(build: u64, components: &[Component]) -> InstalledRelease {
        InstalledRelease {
            release: Release {
                build,
                components: components.to_vec(),
                ..sample_release(build)
            },
            files: components
                .iter()
                .map(|c| InstalledComponent {
                    id: c.id.clone(),
                    digest: c.digest.clone(),
                    files: vec![],
                })
                .collect(),
        }
    }

    fn signed(release: &Release) -> (Vec<u8>, String, Vec<u8>) {
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        let pair = Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();
        let manifest = serde_json::to_vec(release).unwrap();
        let signature =
            base64::engine::general_purpose::STANDARD.encode(pair.sign(&manifest).as_ref());
        (manifest, signature, pair.public_key().as_ref().to_vec())
    }

    fn pointer(build: u64) -> FeedPointer {
        FeedPointer {
            schema: 1,
            version: "1.2.0".into(),
            build,
            manifest: format!("{build}/manifest.json"),
            signature: format!("{build}/manifest.json.sig"),
            download_size_full: 0,
        }
    }

    #[test]
    fn each_target_reads_its_own_pointer() {
        assert_eq!(
            pointer_file("aarch64-pc-windows-msvc"),
            "latest-aarch64-pc-windows-msvc.json"
        );
    }

    #[test]
    fn downloads_only_changed_components() {
        let have = installed(1, &[component("shell", 'a'), component("deps", 'b')]);
        let next = Release {
            build: 2,
            components: vec![component("shell", 'c'), component("deps", 'b')],
            ..sample_release(2)
        };
        let (manifest, signature, key) = signed(&next);
        let plan = plan_update(&have, &pointer(2), &manifest, &signature, &key)
            .unwrap()
            .unwrap();
        assert_eq!(plan.packs, vec![component("shell", 'c').pack]);
        assert_eq!(plan.download_size(), 40);
    }

    #[test]
    fn same_or_older_build_is_no_update() {
        let have = installed(5, &[component("shell", 'a')]);
        assert_eq!(
            plan_update(&have, &pointer(5), b"", "", &[0; 32]).unwrap(),
            None
        );
        assert_eq!(
            plan_update(&have, &pointer(4), b"", "", &[0; 32]).unwrap(),
            None
        );
    }

    #[test]
    fn refuses_a_bad_signature_a_mismatched_build_or_another_target() {
        let have = installed(1, &[component("shell", 'a')]);
        let next = Release {
            build: 2,
            components: vec![component("shell", 'c')],
            ..sample_release(2)
        };
        let (manifest, signature, key) = signed(&next);
        let (_, _, other_key) = signed(&next);
        assert!(plan_update(&have, &pointer(2), &manifest, &signature, &other_key).is_err());
        assert!(plan_update(&have, &pointer(3), &manifest, &signature, &key).is_err());
        let foreign = Release {
            target: "x86_64-pc-windows-msvc".into(),
            ..next
        };
        let (manifest, signature, key) = signed(&foreign);
        assert!(plan_update(&have, &pointer(2), &manifest, &signature, &key).is_err());
    }

    #[test]
    fn joins_urls() {
        assert_eq!(
            join_url("https://u.example/mokun/", "/latest.json"),
            "https://u.example/mokun/latest.json"
        );
        assert_eq!(
            join_url("file:///C:/feed", "packs/a.tar.zst"),
            "file:///C:/feed/packs/a.tar.zst"
        );
    }
}
