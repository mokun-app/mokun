//! Only a successful fetch names the clone folder to attach.

use super::design_sources::fetched_path;
use super::runtime_connection::IpcResponse;

fn response(result: serde_json::Value) -> IpcResponse {
    IpcResponse {
        id: "r1".to_owned(),
        result: Some(result),
        error: None,
    }
}

#[test]
fn only_a_successful_fetch_names_a_folder() {
    assert_eq!(
        fetched_path(&response(
            serde_json::json!({ "success": true, "path": "/data/sources/acme" })
        )),
        Some("/data/sources/acme".to_owned())
    );
    assert_eq!(
        fetched_path(&response(
            serde_json::json!({ "success": false, "error": "no network", "path": "/data/x" })
        )),
        None
    );
    assert_eq!(
        fetched_path(&response(
            serde_json::json!({ "success": true, "path": "" })
        )),
        None
    );
    assert_eq!(
        fetched_path(&response(serde_json::json!({ "success": true }))),
        None
    );
}
