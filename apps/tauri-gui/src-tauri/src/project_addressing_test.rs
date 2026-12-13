//! A project is named by id: the table, the id → root resolution and its refusals.

use super::project_addressing::{
    address_request, is_project_addressed, project_root, PROJECT_ADDRESSED_METHODS,
};
use super::renderer_paths::RENDERER_PATH_KEYS;
use super::runtime_connection::IpcRequest;

fn request(method: &str, params: Option<serde_json::Value>) -> IpcRequest {
    IpcRequest {
        id: "r1".to_owned(),
        method: method.to_owned(),
        session_id: None,
        params,
    }
}

fn listing() -> serde_json::Value {
    serde_json::json!({ "projects": [
        { "id": "p1", "name": "One", "workspaceRoot": "/data/Chat Projects/Projects/p1" },
        { "id": "bare", "name": "No root" },
        { "id": "blank", "name": "Blank", "workspaceRoot": "  " }
    ] })
}

#[test]
fn every_addressed_method_is_a_workspace_root_method_the_generic_transport_refuses() {
    for method in PROJECT_ADDRESSED_METHODS {
        let keys = RENDERER_PATH_KEYS
            .iter()
            .find(|(name, _)| name == method)
            .map(|(_, keys)| *keys)
            .unwrap_or_else(|| panic!("{method} is not in the renderer path table"));
        assert!(
            keys.contains(&"workspaceRoot"),
            "{method} has no workspaceRoot key"
        );
    }
}

#[test]
fn resolves_the_root_the_runtime_lists_for_the_id() {
    assert_eq!(
        project_root(&listing(), "p1").unwrap(),
        "/data/Chat Projects/Projects/p1"
    );
}

#[test]
fn refuses_an_unknown_id_and_a_project_without_a_root() {
    for id in ["missing", "bare", "blank", ""] {
        assert!(project_root(&listing(), id).is_err(), "{id}");
    }
    assert!(project_root(&serde_json::json!({}), "p1").is_err());
}

#[test]
fn writes_the_root_beside_the_other_params() {
    let mut call = request("deleteMemory", Some(serde_json::json!({ "id": "m1" })));
    address_request(&mut call, "/root").unwrap();
    assert_eq!(
        call.params.unwrap(),
        serde_json::json!({ "id": "m1", "workspaceRoot": "/root" })
    );
    let mut bare = request("listSkills", None);
    address_request(&mut bare, "/root").unwrap();
    assert_eq!(bare.params.unwrap()["workspaceRoot"], "/root");
}

#[test]
fn refuses_a_method_that_cannot_name_a_project() {
    for method in [
        "createSession",
        "attach",
        "deleteProject",
        "setChatProjectWorkingFolder",
    ] {
        assert!(!is_project_addressed(method), "{method}");
        let mut call = request(method, Some(serde_json::json!({})));
        assert!(address_request(&mut call, "/root").is_err(), "{method}");
    }
}

#[test]
fn refuses_params_that_are_not_an_object() {
    let mut call = request("getSettings", Some(serde_json::json!(["x"])));
    assert!(address_request(&mut call, "/root").is_err());
}
