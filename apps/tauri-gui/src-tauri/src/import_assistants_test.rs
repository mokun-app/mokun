//! The paths of an import flow: a new pick replaces them, "add another file"
//! extends them without duplicates, and the bound holds.

use std::path::{Path, PathBuf};

use super::import_assistants::{is_importable_drop, merge_import_paths, MAX_IMPORT_PATHS};

fn paths(names: &[&str]) -> Vec<PathBuf> {
    names.iter().map(PathBuf::from).collect()
}

#[test]
fn a_new_pick_replaces_the_granted_paths() {
    let merged = merge_import_paths(&paths(&["/a/one.zip"]), paths(&["/b/two.zip"]), false);
    assert_eq!(merged, paths(&["/b/two.zip"]));
}

#[test]
fn adding_keeps_earlier_paths_and_drops_duplicates() {
    let merged = merge_import_paths(
        &paths(&["/a/one.zip"]),
        paths(&["/a/one.zip", "/b/two.zip"]),
        true,
    );
    assert_eq!(merged, paths(&["/a/one.zip", "/b/two.zip"]));
}

#[test]
fn the_number_of_paths_is_bounded() {
    let many: Vec<PathBuf> = (0..MAX_IMPORT_PATHS + 5)
        .map(|index| PathBuf::from(format!("/x/{index}.zip")))
        .collect();
    assert_eq!(merge_import_paths(&[], many, false).len(), MAX_IMPORT_PATHS);
}

#[test]
fn a_drop_takes_folders_and_zip_or_json_files_only() {
    assert!(is_importable_drop(Path::new("/x/export.zip"), false));
    assert!(is_importable_drop(
        Path::new("/x/conversations.JSON"),
        false
    ));
    assert!(is_importable_drop(Path::new("/x/LM Studio"), true));
    assert!(!is_importable_drop(Path::new("/x/photo.png"), false));
    assert!(!is_importable_drop(Path::new("/x/notes"), false));
}
