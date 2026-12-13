//! Design hand-off target: Mokun's own data folder is never a target, and
//! only `success: true` counts.

use std::path::PathBuf;

use super::design_handoff::{design_action_succeeded, handoff_target_refused};
use super::runtime_connection::IpcResponse;

fn temp_dir(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "mokun-design-handoff-{label}-{}",
        uuid::Uuid::new_v4()
    ));
    std::fs::create_dir_all(&dir).expect("create temp dir");
    crate::recent_workspaces::canonical_path(&dir).expect("canonical temp dir")
}

fn response(result: serde_json::Value) -> IpcResponse {
    IpcResponse {
        id: "r1".to_owned(),
        result: Some(result),
        error: None,
    }
}

#[test]
fn mokun_data_folder_is_never_a_target() {
    let data_root = temp_dir("data");
    let chat_workspace = data_root.join("Chat Workspace");
    std::fs::create_dir_all(&chat_workspace).expect("chat workspace");
    let code = temp_dir("code");
    assert!(handoff_target_refused(&data_root, &data_root));
    assert!(handoff_target_refused(&chat_workspace, &data_root));
    assert!(!handoff_target_refused(&code, &data_root));
    // A sibling whose name only starts with the data root's is not inside it.
    let sibling = PathBuf::from(format!("{}-other", data_root.display()));
    assert!(!handoff_target_refused(&sibling, &data_root));
}

#[test]
fn only_a_successful_result_counts() {
    assert!(design_action_succeeded(&response(
        serde_json::json!({ "success": true, "prompt": "Build it" })
    )));
    assert!(!design_action_succeeded(&response(
        serde_json::json!({ "success": false, "error": "no pages" })
    )));
    assert!(!design_action_succeeded(&IpcResponse {
        id: "r1".to_owned(),
        result: None,
        error: None,
    }));
}
