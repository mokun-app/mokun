use std::fs;
use std::path::PathBuf;

use mokun_install::{InstallRoot, InstallState};

use crate::install_layout::version_dir_for;

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("mokun-install-layout-{}", uuid::Uuid::new_v4())))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn installed_root(current: &str) -> (Scratch, InstallRoot) {
    let dir = Scratch::new();
    let root = InstallRoot::new(&dir.0);
    root.write_state(&InstallState {
        current: Some(current.into()),
        previous: None,
        feed: None,
    })
    .unwrap();
    fs::create_dir_all(root.version_dir(current)).unwrap();
    (dir, root)
}

#[test]
fn the_stable_exe_runs_on_the_active_version() {
    let (_dir, root) = installed_root("1.4.0+90");
    assert_eq!(
        version_dir_for(&root.stable_exe()),
        Some(root.version_dir("1.4.0+90"))
    );
}

#[test]
fn an_exe_inside_a_version_folder_keeps_its_own_folder() {
    let (_dir, root) = installed_root("1.4.0+90");
    let older = root.version_dir("1.3.0+80");
    assert_eq!(version_dir_for(&older.join("Mokun.exe")), Some(older));
}

#[test]
fn a_tauri_bundle_is_not_an_engine_install() {
    let dir = Scratch::new();
    assert_eq!(version_dir_for(&dir.0.join("Mokun.exe")), None);
}
