//! Every method in the table refuses each of its keys when the renderer sets
//! one, and nothing else is refused.

use std::collections::HashSet;

use super::renderer_paths::{renderer_path_key, RENDERER_PATH_KEYS};
use super::runtime_connection::IpcRequest;

fn request(method: &str, params: serde_json::Value) -> IpcRequest {
    IpcRequest {
        id: "r1".to_owned(),
        method: method.to_owned(),
        session_id: None,
        params: Some(params),
    }
}

#[test]
fn table_rows_are_unique_and_named() {
    let methods: HashSet<_> = RENDERER_PATH_KEYS
        .iter()
        .map(|(method, _)| *method)
        .collect();
    assert_eq!(methods.len(), RENDERER_PATH_KEYS.len());
    for (method, keys) in RENDERER_PATH_KEYS {
        assert!(!method.is_empty());
        assert!(!keys.is_empty(), "{method} has no keys");
        let unique: HashSet<_> = keys.iter().collect();
        assert_eq!(unique.len(), keys.len(), "{method} repeats a key");
    }
}

#[test]
fn every_listed_key_is_refused_for_its_method() {
    for (method, keys) in RENDERER_PATH_KEYS {
        for key in *keys {
            let params = serde_json::json!({ "id": "p1", (*key): ["/Users/dev/notes"] });
            assert_eq!(
                renderer_path_key(&request(method, params)),
                Some(*key),
                "{method}.{key}"
            );
        }
    }
}

#[test]
fn null_or_missing_keys_and_other_methods_pass() {
    for (method, keys) in RENDERER_PATH_KEYS {
        assert_eq!(
            renderer_path_key(&request(method, serde_json::json!({ "id": "p1" }))),
            None
        );
        for key in *keys {
            let params = serde_json::json!({ (*key): null });
            assert_eq!(
                renderer_path_key(&request(method, params)),
                None,
                "{method}.{key}"
            );
        }
        let no_params = IpcRequest {
            id: "r1".to_owned(),
            method: (*method).to_owned(),
            session_id: None,
            params: None,
        };
        assert_eq!(renderer_path_key(&no_params), None);
    }
    for method in ["getDesignPack", "readWorkspaceFile", "deleteProject"] {
        let params = serde_json::json!({ "path": "/elsewhere", "workspaceRoot": "/elsewhere" });
        assert_eq!(
            renderer_path_key(&request(method, params)),
            None,
            "{method}"
        );
    }
}

#[test]
fn a_project_update_may_carry_every_other_field() {
    let params = serde_json::json!({ "id": "p1", "name": "Brand", "pinned": true, "design": {} });
    assert_eq!(
        renderer_path_key(&request("updateChatProject", params)),
        None
    );
    let params = serde_json::json!({ "id": "p1", "readOnlyPaths": [] });
    assert_eq!(
        renderer_path_key(&request("updateChatProject", params)),
        Some("readOnlyPaths")
    );
}
