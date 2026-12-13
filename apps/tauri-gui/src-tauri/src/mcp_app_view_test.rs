//! MCP App host pages: bounded one-time staging and the isolation headers.

use crate::mcp_app_view::{
    respond, token_from_path, view_url, McpAppViews, MAX_STAGED_BYTES, MAX_STAGED_VIEWS,
    MCP_APP_RESPONSE_CSP,
};
use tauri::http::Request;

fn get(views: &McpAppViews, path: &str) -> tauri::http::Response<std::borrow::Cow<'static, [u8]>> {
    let request = Request::builder()
        .uri(format!("mokun-mcp-app://localhost{path}"))
        .body(Vec::new())
        .expect("request");
    respond(views, &request)
}

#[test]
fn serves_a_staged_page_with_an_opaque_origin_sandbox() {
    let views = McpAppViews::default();
    let token = views
        .stage("<!doctype html><p>view</p>".to_owned())
        .expect("stage");
    let response = get(&views, &format!("/{token}"));
    assert_eq!(response.status(), 200);
    assert_eq!(
        response.headers().get("Content-Security-Policy").unwrap(),
        MCP_APP_RESPONSE_CSP
    );
    assert_eq!(response.headers().get("Cache-Control").unwrap(), "no-store");
    assert_eq!(response.body().as_ref(), b"<!doctype html><p>view</p>");
    assert!(view_url(&token).ends_with(&token));
}

#[test]
fn unknown_released_or_malformed_tokens_are_not_found() {
    let views = McpAppViews::default();
    let token = views.stage("<p>x</p>".to_owned()).expect("stage");
    assert_eq!(get(&views, "/deadbeef").status(), 404);
    assert_eq!(get(&views, "/../etc/passwd").status(), 404);
    views.release(&token);
    assert_eq!(get(&views, &format!("/{token}")).status(), 404);
    assert!(token_from_path("/ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ").is_none());
}

#[test]
fn staging_is_bounded() {
    let views = McpAppViews::default();
    assert!(views.stage(String::new()).is_err());
    assert!(views.stage("x".repeat(MAX_STAGED_BYTES + 1)).is_err());
    let first = views.stage("<p>0</p>".to_owned()).expect("stage");
    for index in 0..MAX_STAGED_VIEWS {
        views.stage(format!("<p>{index}</p>")).expect("stage");
    }
    assert!(views.page(&first).is_none(), "oldest page is evicted");
}
