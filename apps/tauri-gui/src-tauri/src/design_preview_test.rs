//! Design preview frames (`mokun-design:`): token staging, folder
//! confinement, the agent on every request of the folder (a version only on
//! the staged page), and the isolation headers
//! that keep the frame an opaque origin without Tauri IPC.

use crate::design_preview::{
    frame_csp, load_failure_page, page_url, respond, token_from_url, upstream_for,
    validate_page_ref, DesignPreviews, StagedPage, DESIGN_FRAME_SANDBOX, MAX_STAGED_PAGES,
};
use crate::runtime_connection::ArtifactResponse;
use tauri::http::{Request, StatusCode};

const PAGE: &str = "artifacts/landing page/index.html";

fn staged(previews: &DesignPreviews) -> String {
    previews
        .stage(StagedPage {
            connection_id: "conn-1".to_owned(),
            session_id: "chat-1".to_owned(),
            page_ref: PAGE.to_owned(),
        })
        .expect("stage")
}

/// The path-and-query of a frame URL in either platform form.
fn path_of(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    rest.find('/').map_or("", |index| &rest[index..])
}

fn request(path_and_query: &str) -> Request<Vec<u8>> {
    Request::builder()
        .uri(format!("mokun-design://localhost{path_and_query}"))
        .body(Vec::new())
        .unwrap_or_else(|error| panic!("{path_and_query}: {error}"))
}

#[test]
fn the_staged_page_is_asked_with_the_agent_and_its_version() {
    let previews = DesignPreviews::default();
    let token = staged(&previews);
    let upstream = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/artifacts/landing%20page/index.html?version=run-42&r=3"
        )),
    )
    .expect("upstream");
    assert_eq!(upstream.connection_id, "conn-1");
    assert_eq!(upstream.session_id, "chat-1");
    assert_eq!(upstream.relative_path, PAGE);
    assert_eq!(
        upstream.query,
        vec![
            ("view", "design".to_owned()),
            ("version", "run-42".to_owned())
        ]
    );
    assert!(
        page_url(&token, PAGE).ends_with(&format!("/{token}/artifacts/landing%20page/index.html"))
    );
}

#[test]
fn every_request_of_the_folder_asks_for_the_design_view_without_a_version() {
    let previews = DesignPreviews::default();
    let token = staged(&previews);
    let upstream = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/artifacts/landing%20page/design-system/tokens.css?version=x"
        )),
    )
    .expect("asset");
    assert_eq!(
        upstream.relative_path,
        "artifacts/landing page/design-system/tokens.css"
    );
    assert_eq!(
        upstream.query,
        vec![("view", "design".to_owned())],
        "assets ask the design view (served unchanged), never a version"
    );
    let linked = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/artifacts/landing%20page/about.html?version=run-42"
        )),
    )
    .expect("a page reached by a link");
    assert_eq!(linked.relative_path, "artifacts/landing page/about.html");
    assert_eq!(
        linked.query,
        vec![("view", "design".to_owned())],
        "a link target gets the agent but never the staged page's version"
    );
}

#[test]
fn a_token_reaches_only_its_own_folder() {
    let previews = DesignPreviews::default();
    let token = staged(&previews);
    for path in [
        "/artifacts/other/index.html".to_owned(),
        "/uploads/secret.txt".to_owned(),
        "/artifacts/landing%20page/../other/index.html".to_owned(),
        "/artifacts/landing%20page/%2e%2e/x.html".to_owned(),
        "/artifacts/landing%20page/.mokun/specs/index.html.comments.json".to_owned(),
        "/artifacts/landing%20page/a%2Fb.css".to_owned(),
        "/artifacts/landing%20page//x.css".to_owned(),
    ] {
        let uri = format!("/{token}{path}");
        let status = upstream_for(&previews, "main", &request(&uri)).expect_err(&path);
        assert!(
            status == StatusCode::NOT_FOUND || status == StatusCode::BAD_REQUEST,
            "{path}: {status}"
        );
    }
    let unknown = "0".repeat(32);
    assert_eq!(
        upstream_for(
            &previews,
            "main",
            &request(&format!("/{unknown}/artifacts/landing%20page/index.html"))
        )
        .unwrap_err(),
        StatusCode::NOT_FOUND
    );
    previews.release(&token);
    assert_eq!(
        upstream_for(
            &previews,
            "main",
            &request(&format!("/{token}/artifacts/landing%20page/index.html"))
        )
        .unwrap_err(),
        StatusCode::NOT_FOUND
    );
}

#[test]
fn only_the_main_webview_and_get_are_served() {
    let previews = DesignPreviews::default();
    let token = staged(&previews);
    let path = format!("/{token}/artifacts/landing%20page/index.html");
    assert_eq!(
        upstream_for(&previews, "preview-abc", &request(&path)).unwrap_err(),
        StatusCode::FORBIDDEN
    );
    let post = Request::builder()
        .method("POST")
        .uri(format!("mokun-design://localhost{path}"))
        .body(Vec::new())
        .expect("request");
    assert_eq!(
        upstream_for(&previews, "main", &post).unwrap_err(),
        StatusCode::METHOD_NOT_ALLOWED
    );
}

#[test]
fn a_malformed_version_is_dropped() {
    let previews = DesignPreviews::default();
    let token = staged(&previews);
    let upstream = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/artifacts/landing%20page/index.html?version=%3Cscript%3E"
        )),
    )
    .expect("page");
    assert_eq!(upstream.query, vec![("view", "design".to_owned())]);
}

#[test]
fn the_staged_page_alone_may_ask_for_its_draft() {
    let previews = DesignPreviews::default();
    let token = staged(&previews);
    let draft = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/artifacts/landing%20page/index.html?draft=1&rev=12&r=4"
        )),
    )
    .expect("draft");
    assert_eq!(
        draft.query,
        vec![("view", "design".to_owned()), ("draft", "1".to_owned())],
        "the revision and load counters stay on this side"
    );
    for path in [
        "artifacts/landing%20page/about.html?draft=1",
        "artifacts/landing%20page/design-system/tokens.css?draft=1",
    ] {
        let other = upstream_for(&previews, "main", &request(&format!("/{token}/{path}")))
            .expect("a page or asset of the folder");
        assert_eq!(other.query, vec![("view", "design".to_owned())], "{path}");
    }
    let odd = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/artifacts/landing%20page/index.html?draft=yes"
        )),
    )
    .expect("page");
    assert_eq!(odd.query, vec![("view", "design".to_owned())]);
}

#[test]
fn the_staged_drafts_source_is_asked_for_only_beside_the_draft() {
    let previews = DesignPreviews::default();
    let token = staged(&previews);
    let source = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/artifacts/landing%20page/index.html?draft=1&source=1"
        )),
    )
    .expect("draft source");
    assert_eq!(
        source.query,
        vec![
            ("view", "design".to_owned()),
            ("draft", "1".to_owned()),
            ("source", "1".to_owned())
        ]
    );
    for path in [
        "artifacts/landing%20page/index.html?source=1",
        "artifacts/landing%20page/about.html?draft=1&source=1",
    ] {
        let other = upstream_for(&previews, "main", &request(&format!("/{token}/{path}")))
            .expect("the page or another page");
        assert!(
            other.query.iter().all(|(name, _)| *name != "source"),
            "{path}"
        );
    }
}

const FS_PAGE: &str = "@fs/Users/me/site map/index.html";

#[test]
fn a_working_folder_page_is_staged_and_reaches_only_its_own_folder() {
    let previews = DesignPreviews::default();
    assert!(validate_page_ref(FS_PAGE).is_ok());
    let token = previews
        .stage(StagedPage {
            connection_id: "conn-1".to_owned(),
            session_id: "chat-1".to_owned(),
            page_ref: FS_PAGE.to_owned(),
        })
        .expect("stage");
    let url = page_url(&token, FS_PAGE);
    assert!(
        url.ends_with(&format!("/{token}/%40fs/Users/me/site%20map/index.html")),
        "{url}"
    );
    let path = path_of(&url);

    let page = upstream_for(
        &previews,
        "main",
        &request(&format!("{path}?version=run-7")),
    )
    .expect("the page");
    assert_eq!(page.relative_path, FS_PAGE);
    assert_eq!(page.session_id, "chat-1");
    assert_eq!(
        page.query,
        vec![
            ("view", "design".to_owned()),
            ("version", "run-7".to_owned())
        ]
    );

    let asset = upstream_for(
        &previews,
        "main",
        &request(&format!("/{token}/%40fs/Users/me/site%20map/css/app.css")),
    )
    .expect("an asset of the folder");
    assert_eq!(asset.relative_path, "@fs/Users/me/site map/css/app.css");
    assert_eq!(asset.query, vec![("view", "design".to_owned())]);

    for outside in [
        "/%40fs/Users/me/secret.txt",
        "/%40fs/Users/me/site%20map/../secret.txt",
        "/%40fs/Users/me/site%20map/.env",
        "/%40fs/Users/me/site%20mapx/a.css",
        "/%40fs/Users/me/site%20map/a%2Fb.css",
        "/Users/me/site%20map/index.html",
    ] {
        assert!(
            upstream_for(&previews, "main", &request(&format!("/{token}{outside}"))).is_err(),
            "{outside}"
        );
    }
}

const MOCKUP_PAGE: &str = "@fs/Users/me/app/.mokun/mockups/home/index.html";

#[test]
fn a_code_mockup_is_staged_and_reaches_its_own_folder_only() {
    let previews = DesignPreviews::default();
    assert!(validate_page_ref(MOCKUP_PAGE).is_ok());
    let token = previews
        .stage(StagedPage {
            connection_id: "conn-1".to_owned(),
            session_id: "chat-1".to_owned(),
            page_ref: MOCKUP_PAGE.to_owned(),
        })
        .expect("stage");
    let url = page_url(&token, MOCKUP_PAGE);
    let path = path_of(&url);
    let page = upstream_for(&previews, "main", &request(path)).expect("the mockup");
    assert_eq!(page.relative_path, MOCKUP_PAGE);
    let asset = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/%40fs/Users/me/app/.mokun/mockups/home/app.css"
        )),
    )
    .expect("an asset of the mockup folder");
    assert_eq!(
        asset.relative_path,
        "@fs/Users/me/app/.mokun/mockups/home/app.css"
    );
    // The product's own files and the mockup's dot files stay out of reach.
    for outside in [
        "/%40fs/Users/me/app/dist/app.css",
        "/%40fs/Users/me/app/.mokun/mockups/other/index.html",
        "/%40fs/Users/me/app/.mokun/mockups/home/.env",
        "/%40fs/Users/me/app/.mokun/mockups/home/.git/config",
    ] {
        assert_eq!(
            upstream_for(&previews, "main", &request(&format!("/{token}{outside}"))).unwrap_err(),
            StatusCode::NOT_FOUND,
            "{outside}"
        );
    }
}

#[test]
fn only_the_mockups_subtree_of_a_working_folder_may_be_hidden() {
    for bad in [
        "@fs/Users/me/app/.mokun/index.html",
        "@fs/Users/me/app/.mokun/specs/index.html",
        "@fs/Users/me/app/.Mokun/mockups/home/index.html",
        "@fs/Users/me/app/.mokun/mockups/.draft/index.html",
        "@fs/Users/me/app/.mokun/mockups/index.html/.x/y.html",
        "@fs/Users/me/.git/.mokun/mockups/home/index.html",
        "artifacts/.mokun/mockups/home/index.html",
        "@fs/Users/me/app/.mokun/mockups",
    ] {
        assert!(validate_page_ref(bad).is_err(), "{bad}");
    }
}

#[test]
fn staging_takes_pages_only_and_is_bounded() {
    let previews = DesignPreviews::default();
    for bad in [
        "artifacts/x/data.json",
        "artifacts/.mokun/x.html",
        "../x.html",
        "/abs/x.html",
        "elsewhere/x.html",
        "@fs/Users/me/data.json",
        "@fs/Users/me/.hidden/x.html",
        "@fs/Users/../x.html",
        "@fs/x.html/",
    ] {
        assert!(validate_page_ref(bad).is_err(), "{bad}");
    }
    assert!(previews
        .stage(StagedPage {
            connection_id: "c".to_owned(),
            session_id: "../evil".to_owned(),
            page_ref: PAGE.to_owned(),
        })
        .is_err());
    let first = staged(&previews);
    for _ in 0..MAX_STAGED_PAGES {
        staged(&previews);
    }
    assert!(previews.page(&first).is_none(), "oldest page is evicted");
}

#[test]
fn a_token_in_use_outlives_staging_churn() {
    let previews = DesignPreviews::default();
    let shown = staged(&previews);
    for _ in 0..MAX_STAGED_PAGES - 1 {
        staged(&previews);
    }
    assert!(
        previews.page(&shown).is_some(),
        "serving a request refreshes it"
    );
    for _ in 0..MAX_STAGED_PAGES - 1 {
        staged(&previews);
    }
    assert!(
        previews.page(&shown).is_some(),
        "the page that keeps being asked for is not the one evicted"
    );
}

#[test]
fn a_failed_load_answers_an_inert_page_instead_of_a_blank_body() {
    let bad_gateway = respond(Err(StatusCode::BAD_GATEWAY));
    assert_eq!(bad_gateway.status(), 502);
    assert_eq!(
        bad_gateway.headers().get("Content-Type").unwrap(),
        "text/html; charset=utf-8"
    );
    let body = String::from_utf8(bad_gateway.into_body()).expect("utf-8");
    assert!(body.contains("502"));
    assert!(!body.contains("<script"), "{body}");
    assert_eq!(
        load_failure_page(StatusCode::NOT_FOUND),
        load_failure_page(StatusCode::NOT_FOUND)
    );

    let empty_404 = respond(Ok(ArtifactResponse {
        status: 404,
        content_type: String::new(),
        csp: None,
        export_note: None,
        export_note_text: None,
        body: Vec::new(),
    }));
    assert_eq!(empty_404.status(), 404);
    assert!(!empty_404.body().is_empty());

    let json_error = respond(Ok(ArtifactResponse {
        status: 404,
        content_type: "application/json".to_owned(),
        csp: None,
        export_note: None,
        export_note_text: None,
        body: br#"{"error":"Not found"}"#.to_vec(),
    }));
    assert_eq!(
        json_error.body().as_slice(),
        br#"{"error":"Not found"}"#,
        "the runtime's own error body is passed through"
    );
}

#[test]
fn token_urls_round_trip_on_every_platform_form() {
    let token = "a".repeat(32);
    assert_eq!(
        token_from_url(&format!("mokun-design://localhost/{token}/x/y.html")),
        Some(token.as_str())
    );
    assert_eq!(
        token_from_url(&format!(
            "http://mokun-design.localhost/{token}/x/y.html?version=1"
        )),
        Some(token.as_str())
    );
    assert_eq!(token_from_url(&format!("/{token}/x")), Some(token.as_str()));
    assert_eq!(token_from_url("mokun-design://localhost/short/x"), None);
}

#[test]
fn every_answer_is_an_opaque_origin_sandbox_without_frame_ancestors() {
    let csp = frame_csp(Some(
        "default-src 'self' data:; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; sandbox allow-same-origin; connect-src 'none'",
    ));
    assert!(csp.ends_with(DESIGN_FRAME_SANDBOX));
    assert!(!csp.contains("allow-same-origin"));
    // Dialogs and form submit events, nothing that reaches out of the frame.
    let tokens: Vec<&str> = DESIGN_FRAME_SANDBOX.split_whitespace().collect();
    assert_eq!(
        tokens,
        ["sandbox", "allow-scripts", "allow-modals", "allow-forms"]
    );
    assert!(!csp.contains("frame-ancestors"));
    assert!(csp.contains("default-src 'self' mokun-design: http://mokun-design.localhost data:"));
    assert!(csp.contains("connect-src 'none'"));
    assert_eq!(frame_csp(None), DESIGN_FRAME_SANDBOX);

    let page = respond(Ok(ArtifactResponse {
        status: 200,
        content_type: "text/html; charset=utf-8".to_owned(),
        csp: Some("default-src 'self'".to_owned()),
        export_note: None,
        export_note_text: None,
        body: b"<p>page</p>".to_vec(),
    }));
    assert_eq!(page.status(), 200);
    let header = |name: &str| {
        page.headers()
            .get(name)
            .unwrap()
            .to_str()
            .unwrap()
            .to_owned()
    };
    assert!(header("Content-Security-Policy").ends_with(DESIGN_FRAME_SANDBOX));
    assert_eq!(header("Access-Control-Allow-Origin"), "*");
    assert_eq!(header("Cache-Control"), "no-store");
    assert_eq!(header("Content-Type"), "text/html; charset=utf-8");

    let refused = respond(Err(StatusCode::FORBIDDEN));
    assert_eq!(refused.status(), 403);
    assert_eq!(
        refused.headers().get("Content-Security-Policy").unwrap(),
        DESIGN_FRAME_SANDBOX
    );
    let missing = respond(Ok(ArtifactResponse {
        status: 404,
        content_type: String::new(),
        csp: None,
        export_note: None,
        export_note_text: None,
        body: Vec::new(),
    }));
    assert_eq!(missing.status(), 404);
}

/// WebView2 hands the handler the scheme's own form (`mokun-design://localhost/…`);
/// a handler given the `http://mokun-design.localhost/…` spelling answers the same.
#[test]
fn a_windows_working_folder_page_is_reached_in_either_url_form() {
    const DRIVE_PAGE: &str = "@fs/C:/Users/alice doe/site/index.html";
    let previews = DesignPreviews::default();
    let token = previews
        .stage(StagedPage {
            connection_id: "conn-1".to_owned(),
            session_id: "chat-1".to_owned(),
            page_ref: DRIVE_PAGE.to_owned(),
        })
        .expect("a drive-letter ref is staged");
    let url = page_url(&token, DRIVE_PAGE);
    assert!(
        url.ends_with(&format!(
            "/{token}/%40fs/C%3A/Users/alice%20doe/site/index.html"
        )),
        "{url}"
    );
    for form in [
        format!("mokun-design://localhost{}", path_of(&url)),
        format!("http://mokun-design.localhost{}", path_of(&url)),
    ] {
        let request = Request::builder()
            .uri(format!("{form}?r=0"))
            .body(Vec::new())
            .expect("request");
        let page = upstream_for(&previews, "main", &request).expect(&form);
        assert_eq!(page.relative_path, DRIVE_PAGE);
    }
    let asset = upstream_for(
        &previews,
        "main",
        &request(&format!(
            "/{token}/%40fs/C%3A/Users/alice%20doe/site/css/app.css"
        )),
    )
    .expect("an asset of the folder");
    assert_eq!(
        asset.relative_path,
        "@fs/C:/Users/alice doe/site/css/app.css"
    );
    for outside in [
        "/%40fs/C%3A/Users/alice%20doe/other/index.html",
        "/%40fs/D%3A/Users/alice%20doe/site/index.html",
        "/%40fs/C%3A/Users/alice%20doe/site/..%5Csecret.txt",
    ] {
        assert!(
            upstream_for(&previews, "main", &request(&format!("/{token}{outside}"))).is_err(),
            "{outside}"
        );
    }
}
