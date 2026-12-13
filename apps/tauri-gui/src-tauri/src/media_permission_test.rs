use crate::media_permission::is_app_origin;

#[test]
fn the_apps_own_pages_are_trusted() {
    for uri in [
        "tauri://localhost",
        "tauri://localhost/index.html",
        "http://tauri.localhost/",
        "https://tauri.localhost/index.html",
    ] {
        assert!(is_app_origin(uri, false), "{uri}");
    }
}

#[test]
fn the_dev_server_counts_only_in_a_debug_build_and_on_its_port() {
    assert!(is_app_origin("http://localhost:1420/", true));
    assert!(!is_app_origin("http://localhost:1420/", false));
    assert!(!is_app_origin("http://localhost:8080/", true));
    assert!(!is_app_origin("https://localhost:1420/", true));
}

#[test]
fn every_other_origin_keeps_the_engines_default() {
    for uri in [
        "",
        "not a url",
        "https://example.com/",
        "https://tauri.localhost.evil.example/",
        "http://evil.example/tauri.localhost",
        "mokun-mcp-app://localhost/x",
        "mokun-design://localhost/x",
        "http://mokun-mcp-app.localhost/x",
        "about:blank",
        "file:///tmp/x.html",
    ] {
        assert!(!is_app_origin(uri, true), "{uri}");
    }
}
