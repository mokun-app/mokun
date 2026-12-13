//! Indexed roots: only absolute paths the runtime's index status names —
//! folder rows and the failed files of folders no longer open.

use std::path::PathBuf;

use super::indexed_roots::index_roots_from_status;
use super::recent_workspaces::resolve_managed_path;

#[test]
fn reads_folder_rows_and_leftover_failed_files_only() {
    let status = serde_json::json!({
        "available": true,
        "enabled": true,
        "lastError": "/elsewhere/ignored.docx",
        "sources": [
            { "path": "/Users/me/Kunden", "label": "Kunden", "kind": "read-only" },
            { "path": "relative/not-a-root", "label": "x", "kind": "read-only" }
        ],
        "other": { "errors": [{ "path": "/Users/me/Alt/kaputt.docx", "error": "unreadable" }] }
    });
    assert_eq!(
        index_roots_from_status(&status),
        vec![
            PathBuf::from("/Users/me/Kunden"),
            PathBuf::from("/Users/me/Alt/kaputt.docx")
        ]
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
