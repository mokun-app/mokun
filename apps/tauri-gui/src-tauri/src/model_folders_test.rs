//! Only a folder the runtime lists may be named by the renderer.

use std::path::PathBuf;

use super::model_folders::{listed_path, Listed};

/// An invented path that is absolute on this system: Windows wants a drive.
fn absolute(path: &str) -> String {
    if cfg!(windows) {
        format!("C:{path}")
    } else {
        path.to_owned()
    }
}

#[test]
fn takes_a_listed_folder_and_nothing_around_it() {
    let folder = absolute("/data/models");
    let answer = serde_json::json!({
        "success": true,
        "library": { "folders": [{ "path": folder }, { "path": "models" }, {}] }
    });
    assert_eq!(
        listed_path(&answer, Listed::Folder, &folder),
        Some(PathBuf::from(&folder))
    );
    for other in [
        absolute("/data"),
        absolute("/data/models/acme"),
        absolute("/data/models/../secrets"),
        "models".to_owned(),
    ] {
        assert_eq!(
            listed_path(&answer, Listed::Folder, &other),
            None,
            "{other}"
        );
    }
}

#[test]
fn takes_the_file_of_a_listed_model_and_no_other() {
    let file = absolute("/data/models/acme/heron.gguf");
    let folder = absolute("/data/models");
    let answer = serde_json::json!({
        "library": { "folders": [{ "path": folder }], "models": [{ "file": file }] }
    });
    let named = |path: &str| listed_path(&answer, Listed::ModelFile, path);
    assert_eq!(named(&file), Some(PathBuf::from(&file)));
    assert_eq!(named(&folder), None);
    assert_eq!(named(&absolute("/data/models/acme/other.gguf")), None);
}

#[test]
fn a_refusal_lists_nothing() {
    let refused = serde_json::json!({ "success": false, "code": "unavailable" });
    assert_eq!(
        listed_path(&refused, Listed::Folder, &absolute("/data/models")),
        None
    );
}
