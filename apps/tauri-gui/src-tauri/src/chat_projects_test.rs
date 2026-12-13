//! Start-screen project list: a read-only, tolerant view of the runtime's
//! chat project index.

use std::fs;
use std::path::PathBuf;

use super::chat_projects::{index_path, list, recents_from_index, ChatProjectRecent};

fn scratch_root() -> PathBuf {
    std::env::temp_dir().join(format!("mokun-chat-projects-{}", uuid::Uuid::new_v4()))
}

#[test]
fn reads_chat_and_design_records_with_ms_stamps() {
    let index = serde_json::json!({
        "schemaVersion": 4,
        "projects": [
            {
                "id": "landing-a1",
                "name": "Landing page",
                "rootPath": "/data/Chat Projects/Projects/landing-a1",
                "createdAt": 1_791_614_000.5,
                "updatedAt": 1_791_614_856.325,
                "lastViewedAt": 1_791_616_247_979_u64,
                "design": { "type": "prototype" }
            },
            {
                "id": "japan-42",
                "name": "Japan",
                "rootPath": "/data/Chat Projects/Projects/japan-42",
                "createdAt": 1_782_670_082.041,
                "updatedAt": 1_782_670_082.041,
                "lastViewedAt": null,
                "design": null
            },
            { "id": "legacy", "name": "No update stamp", "createdAt": 1_700_000_000 },
            { "id": "never", "name": "No stamps at all" }
        ]
    });
    let recents = recents_from_index(&index);
    assert_eq!(
        recents,
        vec![
            ChatProjectRecent {
                id: "landing-a1".into(),
                name: "Landing page".into(),
                root_path: Some("/data/Chat Projects/Projects/landing-a1".into()),
                updated_at: 1_791_614_856_325,
                last_viewed_at: Some(1_791_616_247_979),
                is_design: true,
            },
            ChatProjectRecent {
                id: "japan-42".into(),
                name: "Japan".into(),
                root_path: Some("/data/Chat Projects/Projects/japan-42".into()),
                updated_at: 1_782_670_082_041,
                last_viewed_at: None,
                is_design: false,
            },
            ChatProjectRecent {
                id: "legacy".into(),
                name: "No update stamp".into(),
                root_path: None,
                updated_at: 1_700_000_000_000,
                last_viewed_at: None,
                is_design: false,
            },
            ChatProjectRecent {
                id: "never".into(),
                name: "No stamps at all".into(),
                root_path: None,
                updated_at: 0,
                last_viewed_at: None,
                is_design: false,
            },
        ]
    );
    let wire = serde_json::to_value(&recents[1]).expect("serialize");
    assert_eq!(
        wire,
        serde_json::json!({
            "id": "japan-42",
            "name": "Japan",
            "rootPath": "/data/Chat Projects/Projects/japan-42",
            "updatedAt": 1_782_670_082_041_u64,
            "isDesign": false
        })
    );
}

#[test]
fn skips_records_without_id_or_name() {
    let index = serde_json::json!({
        "projects": [
            { "name": "No id", "updatedAt": 1 },
            { "id": "", "name": "Empty id", "updatedAt": 1 },
            { "id": "no-name", "updatedAt": 1 },
            "not a record",
            { "id": "ok", "name": "Kept", "updatedAt": "soon" }
        ]
    });
    let recents = recents_from_index(&index);
    assert_eq!(recents.len(), 1);
    assert_eq!(recents[0].id, "ok");
    assert_eq!(recents[0].updated_at, 0);
}

#[test]
fn missing_or_corrupt_index_lists_nothing_and_stays_untouched() {
    let root = scratch_root();
    assert!(list(&root).is_empty());

    let path = index_path(&root);
    fs::create_dir_all(path.parent().expect("parent")).expect("index dir");
    fs::write(&path, b"{ not json").expect("corrupt index");
    assert!(list(&root).is_empty());
    assert_eq!(fs::read(&path).expect("still there"), b"{ not json");

    fs::write(&path, br#"{"projects": "nope"}"#).expect("wrong shape");
    assert!(list(&root).is_empty());

    fs::write(
        &path,
        br#"{"projects":[{"id":"default-chat","name":"Mokun Chat","rootPath":"/c","updatedAt":1778842861.5}]}"#,
    )
    .expect("valid index");
    let recents = list(&root);
    assert_eq!(recents.len(), 1);
    assert_eq!(recents[0].updated_at, 1_778_842_861_500);
    let _ = fs::remove_dir_all(root);
}
