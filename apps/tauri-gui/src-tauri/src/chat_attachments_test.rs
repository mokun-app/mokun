//! Chat attachment grants: folders refused, files granted one-shot with the
//! `ChatAttachment` purpose, expired grants pruned, and the per-gesture bound.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex as StdMutex;
use std::time::{Duration, Instant};

use super::chat_attachments::{
    issue_chat_attachment_grants, ChatDropEvent, RejectedDrop, MAX_GRANTS_PER_GESTURE,
};
use super::grants::GRANT_TTL;
use super::{GrantPurpose, PathGrant};

fn temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "mokun-chat-attach-{label}-{}",
        uuid::Uuid::new_v4()
    ));
    std::fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

#[test]
fn grants_files_and_refuses_folders_and_missing_paths() {
    let root = temp_dir("grant");
    let file = root.join("notes.txt");
    std::fs::write(&file, "hello").expect("write file");
    let folder = root.join("photos");
    std::fs::create_dir_all(&folder).expect("create folder");
    let missing = root.join("gone.pdf");
    let table = StdMutex::new(HashMap::new());

    let (grants, rejected) = issue_chat_attachment_grants(&table, &[file.clone(), folder, missing]);

    assert_eq!(grants.len(), 1);
    assert_eq!(grants[0].name, "notes.txt");
    assert!(
        grants[0].display_path.is_none(),
        "renderer never gets the path"
    );
    assert_eq!(
        rejected,
        vec![
            RejectedDrop {
                name: "photos".to_owned(),
                reason: "folder"
            },
            RejectedDrop {
                name: "gone.pdf".to_owned(),
                reason: "unavailable"
            },
        ]
    );
    let table = table.lock().expect("lock");
    let grant = table.get(&grants[0].grant_id).expect("grant stored");
    assert_eq!(grant.purpose, GrantPurpose::ChatAttachment);
    assert!(!grant.directory);
    assert_eq!(grant.path, file);
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn prunes_expired_grants_and_bounds_each_gesture() {
    let root = temp_dir("bound");
    let file = root.join("a.txt");
    std::fs::write(&file, "a").expect("write file");
    let mut initial = HashMap::new();
    if let Some(expired_at) = Instant::now().checked_sub(GRANT_TTL + Duration::from_secs(1)) {
        initial.insert(
            "stale".to_owned(),
            PathGrant {
                path: file.clone(),
                purpose: GrantPurpose::ChatAttachment,
                directory: false,
                created_at: expired_at,
            },
        );
    }
    let table = StdMutex::new(initial);
    let paths = vec![file; MAX_GRANTS_PER_GESTURE + 2];

    let (grants, rejected) = issue_chat_attachment_grants(&table, &paths);

    assert_eq!(grants.len(), MAX_GRANTS_PER_GESTURE);
    assert_eq!(rejected.len(), 2);
    assert!(rejected.iter().all(|entry| entry.reason == "limit"));
    let table = table.lock().expect("lock");
    assert!(!table.contains_key("stale"));
    assert_eq!(table.len(), MAX_GRANTS_PER_GESTURE);
    let _ = std::fs::remove_dir_all(root);
}

#[test]
fn drop_events_serialize_for_the_renderer_decoder() {
    let hover = serde_json::to_value(ChatDropEvent::Hover { x: 1.5, y: 2.0 }).expect("hover");
    assert_eq!(
        hover,
        serde_json::json!({ "phase": "hover", "x": 1.5, "y": 2.0 })
    );
    let leave = serde_json::to_value(ChatDropEvent::Leave).expect("leave");
    assert_eq!(leave, serde_json::json!({ "phase": "leave" }));
    let drop = serde_json::to_value(ChatDropEvent::Drop {
        x: 3.0,
        y: 4.0,
        grants: vec![super::SelectedPathGrant {
            grant_id: "g1".to_owned(),
            name: "a.txt".to_owned(),
            recent_id: None,
            display_path: None,
        }],
        rejected: vec![RejectedDrop {
            name: "photos".to_owned(),
            reason: "folder",
        }],
    })
    .expect("drop");
    assert_eq!(
        drop,
        serde_json::json!({
            "phase": "drop",
            "x": 3.0,
            "y": 4.0,
            "grants": [{ "grantId": "g1", "name": "a.txt" }],
            "rejected": [{ "name": "photos", "reason": "folder" }]
        })
    );
}

#[test]
fn design_source_grants_outlive_the_picker_window_but_not_half_an_hour() {
    let root = temp_dir("design-source");
    let file = root.join("brand.fig");
    std::fs::write(&file, "fig").expect("write file");
    let aged = |minutes: u64| Instant::now().checked_sub(Duration::from_secs(minutes * 60));
    let mut initial = HashMap::new();
    if let (Some(ten), Some(forty)) = (aged(10), aged(40)) {
        for (id, created_at) in [("slow-form", ten), ("abandoned", forty)] {
            initial.insert(
                id.to_owned(),
                PathGrant {
                    path: file.clone(),
                    purpose: GrantPurpose::DesignSource,
                    directory: false,
                    created_at,
                },
            );
        }
    }
    let table = StdMutex::new(initial);
    let _ = issue_chat_attachment_grants(&table, std::slice::from_ref(&file));
    let kept = table.lock().expect("grants lock");
    assert!(
        kept.contains_key("slow-form"),
        "a 10-minute-old setup pick is still valid"
    );
    assert!(
        !kept.contains_key("abandoned"),
        "past half an hour it is pruned"
    );
    let _ = std::fs::remove_dir_all(root);
}
