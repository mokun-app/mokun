//! Indexed roots: only absolute paths the runtime's index status names —
//! folder rows and the failed files of folders no longer open.

use std::path::PathBuf;

use super::indexed_roots::index_roots_from_status;
use super::recent_workspaces::resolve_managed_path;

/// An invented path that is absolute on this system: Windows wants a drive.
fn absolute(path: &str) -> String {
    if cfg!(windows) {
        format!("C:{path}")
    } else {
        path.to_owned()
    }
}

#[test]
fn reads_folder_rows_and_leftover_failed_files_only() {
    let folder = absolute("/Users/me/Kunden");
    let leftover = absolute("/Users/me/Alt/kaputt.docx");
    let status = serde_json::json!({
        "available": true,
        "enabled": true,
        "lastError": absolute("/elsewhere/ignored.docx"),
        "sources": [
            { "path": folder, "label": "Kunden", "kind": "read-only" },
            { "path": "relative/not-a-root", "label": "x", "kind": "read-only" }
        ],
        "other": { "errors": [{ "path": leftover, "error": "unreadable" }] }
    });
    assert_eq!(
        index_roots_from_status(&status),
        vec![PathBuf::from(&folder), PathBuf::from(&leftover)]
    );
}

#[test]
fn an_older_runtime_without_a_breakdown_grants_nothing() {
    let status = serde_json::json!({ "available": true, "enabled": true, "fileCount": 3 });
    assert!(index_roots_from_status(&status).is_empty());
}

#[test]
fn a_listed_file_opens_itself_but_not_its_siblings() {
    let dir = std::env::temp_dir().join(format!("mokun-index-roots-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).expect("create temp dir");
    let listed = dir.join("kaputt.docx");
    let sibling = dir.join("other.docx");
    std::fs::write(&listed, b"x").expect("write listed");
    std::fs::write(&sibling, b"x").expect("write sibling");
    let roots = vec![listed.clone()];
    assert!(resolve_managed_path(&listed, &roots).is_some());
    assert!(resolve_managed_path(&sibling, &roots).is_none());
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_kept_copy_listing_names_only_absolute_folders() {
    let listing = serde_json::json!({
        "success": true,
        "worktrees": [
            { "id": "a", "path": "/work/orchard-fix/.mokun/worktrees/subagent-a" },
            { "id": "b", "path": "relative/copy" },
            { "id": "c" }
        ]
    });
    let copies = crate::indexed_roots::kept_copies_from_listing(&listing);
    if cfg!(unix) {
        assert_eq!(
            copies,
            [std::path::PathBuf::from(
                "/work/orchard-fix/.mokun/worktrees/subagent-a"
            )]
        );
    }
}
