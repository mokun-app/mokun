//! The Design tab's native preview (`mokun-design:`).
//!
//! The preview is an iframe in the main webview, not the chat's Chromium
//! pane. The runtime serves the page (`GET /api/artifacts/<sid>/<ref>
//! ?view=design[&version=<id>]` — the page agent injected, an earlier
//! version's bytes at the page's own URL) behind the private token, so the
//! frame cannot load it directly. The renderer stages a page here
//! (`stage_design_preview`) and frames the token URL
//! `mokun-design://localhost/<token>/<ref>` (Windows:
//! `http://mokun-design.localhost/<token>/<ref>`); this scheme proxies:
//!
//! - one unguessable token per shown page, bounded count, nothing on disk;
//!   a token that serves a request is the most recently used, so eviction
//!   takes the page nobody asked for the longest — the renderer stages again
//!   when it reloads;
//! - a token reaches only its page's own folder (the runtime copies a
//!   design's assets next to the page), never a hidden segment (the
//!   `.mokun/mockups/` of a working-folder page excepted), never
//!   another chat — a page script that learns its token reads its siblings
//!   and nothing else;
//! - every request of the folder is asked with `view=design`: assets come
//!   back unchanged, and every HTML document — a page reached by a link
//!   inside the shown one too — carries the page agent, which boots only in
//!   the frame directly inside the app (never in a frame the page embeds);
//!   `version` (an earlier state's bytes) goes only with the staged page
//!   itself, never with a link target; `draft=1` (the newest state of a page
//!   the chat is still writing) likewise, and `draft=1&source=1` (the end of
//!   its raw source as text) — the revision and load counters
//!   only keep each load a URL of its own and never travel on;
//! - every response carries `sandbox allow-scripts allow-modals allow-forms`
//!   on top of the runtime's policy: the frame always has an opaque origin
//!   (never `allow-same-origin`), so it can never reach the Tauri IPC (no
//!   `main` capability, no same origin) even if a caller forgets the iframe
//!   `sandbox` attribute. `allow-modals` lets a prototype's `alert` /
//!   `confirm` / `prompt` show the webview's own dialogs; `allow-forms` lets
//!   its forms fire `submit` (without it a JS-handled form is dead) — a real
//!   submission stays refused by the runtime's `form-action 'none'`, and this
//!   scheme answers GET only. File inputs need no token. No popups, no top
//!   navigation. The runtime's `'self'` sources name this scheme explicitly,
//!   since an opaque origin matches nothing;
//! - `Access-Control-Allow-Origin: *` lets the opaque frame load fonts and
//!   module scripts of its own folder (CORS-mode requests); WebKitGTK also
//!   needs the scheme itself registered as CORS-enabled
//!   ([`enable_cors_on_linux`]);
//! - a failed load answers a small inert page naming the status, so the
//!   frame never stays blank;
//! - main webview only; GET only; no caching, no referrer.
//!
//! The page talks to the renderer only by `postMessage`
//! (`@mokun/runtime/design-preview-agent`); the renderer treats every
//! message as untrusted data.

use std::collections::VecDeque;
use std::sync::Mutex;

use tauri::http::{header, Method, Request, Response, StatusCode};

/// URI scheme the main webview frames design pages from.
pub const DESIGN_SCHEME: &str = "mokun-design";
/// Pages staged at once (the shown page, Present and a reload in flight).
pub const MAX_STAGED_PAGES: usize = 8;
/// Directive every response carries — see the module docs.
pub const DESIGN_FRAME_SANDBOX: &str = "sandbox allow-scripts allow-modals allow-forms";
/// A page or asset waits at most this long for the runtime.
pub const UPSTREAM_TIMEOUT_SECS: u64 = 60;

/// One staged page: the connection and chat whose folder holds it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StagedPage {
    pub connection_id: String,
    pub session_id: String,
    /// The page ref (`artifacts/<unit>/index.html` in the chat folder, or `@fs/<absolute path>`).
    pub page_ref: String,
}

impl StagedPage {
    /// The folder the token reaches (`artifacts/<unit>/`, `@fs/<absolute folder>/`).
    fn folder(&self) -> &str {
        self.page_ref
            .rfind('/')
            .map_or("", |index| &self.page_ref[..=index])
    }
}

#[derive(Default)]
pub struct DesignPreviews {
    pages: Mutex<VecDeque<(String, StagedPage)>>,
}

impl DesignPreviews {
    pub fn stage(&self, page: StagedPage) -> Result<String, String> {
        validate_page_ref(&page.page_ref)?;
        if page.connection_id.is_empty() || !is_session_id(&page.session_id) {
            return Err("no chat to show the page from".to_owned());
        }
        let token = uuid::Uuid::new_v4().simple().to_string();
        let mut pages = self
            .pages
            .lock()
            .map_err(|_| "design preview store poisoned".to_owned())?;
        pages.push_back((token.clone(), page));
        while pages.len() > MAX_STAGED_PAGES {
            pages.pop_front();
        }
        Ok(token)
    }

    /// The page a token names; a hit makes it the most recently used.
    pub fn page(&self, token: &str) -> Option<StagedPage> {
        let mut pages = self.pages.lock().ok()?;
        let index = pages.iter().position(|(candidate, _)| candidate == token)?;
        let entry = pages.remove(index)?;
        let page = entry.1.clone();
        pages.push_back(entry);
        Some(page)
    }

    pub fn release(&self, token: &str) {
        if let Ok(mut pages) = self.pages.lock() {
            pages.retain(|(candidate, _)| candidate != token);
        }
    }
}

/// The one hidden subtree a working-folder page may live in: the code
/// surface's design mockups, as exact, case-sensitive segments (the runtime's
/// `PREVIEWABLE_HIDDEN_SUBTREES`, which judges the same names below a root;
/// here the root is unknown, so the pair counts wherever it stands).
const MOCKUPS_SEGMENTS: [&str; 2] = [".mokun", "mockups"];

/// Whether a ref names a hidden path: a segment that starts with a dot,
/// except the `.mokun/mockups/` pair of a working-folder (`@fs/`) ref.
fn has_hidden_segment(reference: &str) -> bool {
    let segments: Vec<&str> = reference.split('/').collect();
    let working_folder = segments.first() == Some(&"@fs");
    let mut index = 0;
    while index < segments.len() {
        if working_folder
            && segments[index..].starts_with(&MOCKUPS_SEGMENTS)
            && index + MOCKUPS_SEGMENTS.len() < segments.len()
        {
            index += MOCKUPS_SEGMENTS.len();
            continue;
        }
        if segments[index].starts_with('.') {
            return true;
        }
        index += 1;
    }
    false
}

/// A page ref the preview may show: the runtime's artifact route grammar
/// (`artifact_preview::validate_ref`), an HTML file, no hidden segment.
pub fn validate_page_ref(page_ref: &str) -> Result<(), String> {
    crate::artifact_preview::validate_ref(page_ref).map_err(|error| error.to_string())?;
    if has_hidden_segment(page_ref) {
        return Err("hidden files are not shown".to_owned());
    }
    let lower = page_ref.to_ascii_lowercase();
    if !(lower.ends_with(".html") || lower.ends_with(".htm")) {
        return Err("only pages are shown".to_owned());
    }
    Ok(())
}

/// Runtime `isValidSessionId`: `[A-Za-z0-9][A-Za-z0-9._-]{0,127}`.
fn is_session_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 128
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

/// `mokun-design://localhost/<token>/<ref>` (each segment percent-encoded),
/// or the Windows `http://mokun-design.localhost/…` form of the scheme.
pub fn page_url(token: &str, page_ref: &str) -> String {
    let encoded: Vec<String> = page_ref
        .split('/')
        .map(|segment| url::form_urlencoded::byte_serialize(segment.as_bytes()).collect())
        .map(|segment: String| segment.replace('+', "%20"))
        .collect();
    let path = encoded.join("/");
    if cfg!(windows) {
        format!("http://{DESIGN_SCHEME}.localhost/{token}/{path}")
    } else {
        format!("{DESIGN_SCHEME}://localhost/{token}/{path}")
    }
}

/// The token a staged URL (or its path) names: its first `/<32 hex>` segment.
pub fn token_from_url(url: &str) -> Option<&str> {
    let path = url.split_once("://").map_or(url, |(_, rest)| {
        rest.find('/').map_or("", |index| &rest[index..])
    });
    let token = path.trim_start_matches('/').split('/').next()?;
    (token.len() == 32 && token.bytes().all(|byte| byte.is_ascii_hexdigit())).then_some(token)
}

/// What one scheme request asks the runtime for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpstreamRequest {
    pub connection_id: String,
    pub session_id: String,
    pub relative_path: String,
    pub query: Vec<(&'static str, String)>,
}

/// Map a scheme request onto the runtime route; Err is the status to answer.
pub fn upstream_for(
    previews: &DesignPreviews,
    webview_label: &str,
    request: &Request<Vec<u8>>,
) -> Result<UpstreamRequest, StatusCode> {
    if webview_label != crate::desktop::MAIN_WINDOW_LABEL {
        return Err(StatusCode::FORBIDDEN);
    }
    if request.method() != Method::GET {
        return Err(StatusCode::METHOD_NOT_ALLOWED);
    }
    let path = request.uri().path();
    let token = token_from_url(path).ok_or(StatusCode::NOT_FOUND)?;
    let page = previews.page(token).ok_or(StatusCode::NOT_FOUND)?;
    let rest = path.trim_start_matches('/')[token.len()..].trim_start_matches('/');
    let mut segments = Vec::new();
    for raw in rest.split('/') {
        let segment = percent_decode(raw).ok_or(StatusCode::BAD_REQUEST)?;
        if segment.is_empty()
            || segment.contains('/')
            || segment.contains('\\')
            || segment.contains('\0')
        {
            return Err(StatusCode::NOT_FOUND);
        }
        segments.push(segment);
    }
    let relative_path = segments.join("/");
    if !relative_path.starts_with(page.folder()) || has_hidden_segment(&relative_path) {
        return Err(StatusCode::NOT_FOUND);
    }
    crate::artifact_preview::validate_ref(&relative_path).map_err(|_| StatusCode::NOT_FOUND)?;
    let mut query = vec![("view", "design".to_owned())];
    if relative_path == page.page_ref {
        if let Some(version) = query_value(request.uri().query(), "version") {
            if is_version_id(&version) {
                query.push(("version", version));
            }
        }
        if query_value(request.uri().query(), "draft").as_deref() == Some("1") {
            query.push(("draft", "1".to_owned()));
            // The end of the draft's raw source as plain text: the generating stage's code panel.
            if query_value(request.uri().query(), "source").as_deref() == Some("1") {
                query.push(("source", "1".to_owned()));
            }
        }
    }
    Ok(UpstreamRequest {
        connection_id: page.connection_id,
        session_id: page.session_id,
        relative_path,
        query,
    })
}

/// A version id as the runtime hands it out (a run id): bounded, URL-safe.
fn is_version_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b':'))
}

fn query_value(query: Option<&str>, name: &str) -> Option<String> {
    url::form_urlencoded::parse(query?.as_bytes())
        .find(|(key, _)| key == name)
        .map(|(_, value)| value.into_owned())
}

fn percent_decode(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = raw.get(index + 1..index + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The frame's policy: the runtime's directives (its `'self'` naming this
/// scheme, since the opaque frame origin matches nothing), minus any
/// `frame-ancestors` / `sandbox` of its own, plus [`DESIGN_FRAME_SANDBOX`].
pub fn frame_csp(runtime_csp: Option<&str>) -> String {
    let own = format!("'self' {DESIGN_SCHEME}: http://{DESIGN_SCHEME}.localhost");
    let mut directives: Vec<String> = runtime_csp
        .unwrap_or_default()
        .split(';')
        .map(str::trim)
        .filter(|directive| !directive.is_empty())
        .filter(|directive| {
            let name = directive
                .split_whitespace()
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase();
            name != "frame-ancestors" && name != "sandbox"
        })
        .map(|directive| {
            directive
                .split_whitespace()
                .map(|token| {
                    if token.eq_ignore_ascii_case("'self'") {
                        own.clone()
                    } else {
                        token.to_owned()
                    }
                })
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect();
    directives.push(DESIGN_FRAME_SANDBOX.to_owned());
    directives.join("; ")
}

/// What a frame shows when its page could not be loaded: inert text, no script.
pub fn load_failure_page(status: StatusCode) -> Vec<u8> {
    let reason = status.canonical_reason().unwrap_or("Error");
    format!(
        "<!doctype html><meta charset=\"utf-8\"><title>{code}</title><p style=\"font:14px system-ui,sans-serif;margin:24px\">{code} {reason}</p>",
        code = status.as_u16(),
    )
    .into_bytes()
}

/// The scheme's answer for the runtime's response (or a refusal status).
pub fn respond(
    upstream: Result<crate::runtime_connection::ArtifactResponse, StatusCode>,
) -> Response<Vec<u8>> {
    let builder = Response::builder()
        .header(header::CACHE_CONTROL, "no-store")
        .header("Referrer-Policy", "no-referrer")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    match upstream {
        Ok(answer) => {
            let status = StatusCode::from_u16(answer.status).unwrap_or(StatusCode::BAD_GATEWAY);
            let builder = builder.status(status).header(
                header::CONTENT_SECURITY_POLICY,
                frame_csp(answer.csp.as_deref()),
            );
            if status.as_u16() >= 400 && answer.body.is_empty() {
                return builder
                    .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
                    .body(load_failure_page(status))
                    .unwrap_or_else(|_| Response::new(Vec::new()));
            }
            let builder = if answer.content_type.is_empty() {
                builder
            } else {
                builder.header(header::CONTENT_TYPE, answer.content_type)
            };
            builder.body(answer.body)
        }
        Err(status) => builder
            .status(status)
            .header(header::CONTENT_SECURITY_POLICY, DESIGN_FRAME_SANDBOX)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .body(load_failure_page(status)),
    }
    .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// WebKitGTK only lets an opaque-origin frame fetch module scripts and fonts
/// from a custom scheme that is registered as CORS-enabled (wry registers it
/// as secure only). Registered once on the main webview's context.
#[cfg(target_os = "linux")]
pub fn enable_cors_on_linux(app: &tauri::AppHandle) {
    use tauri::Manager;
    use webkit2gtk::{SecurityManagerExt, WebContextExt, WebViewExt};
    let Some(window) = app.get_webview_window(crate::desktop::MAIN_WINDOW_LABEL) else {
        return;
    };
    if let Err(error) = window.with_webview(|webview| {
        if let Some(manager) = webview
            .inner()
            .context()
            .and_then(|context| context.security_manager())
        {
            manager.register_uri_scheme_as_cors_enabled(DESIGN_SCHEME);
        }
    }) {
        eprintln!("[design-preview] CORS registration failed: {error}");
    }
}

/// Stage a design page; returns the URL the renderer frames.
#[tauri::command]
pub fn stage_design_preview(
    previews: tauri::State<'_, DesignPreviews>,
    connection_id: String,
    session_id: String,
    page_ref: String,
) -> Result<String, String> {
    let token = previews.stage(StagedPage {
        connection_id,
        session_id,
        page_ref: page_ref.clone(),
    })?;
    Ok(page_url(&token, &page_ref))
}

/// Drop a staged page when the frame shows another one or unmounts.
#[tauri::command]
pub fn release_design_preview(previews: tauri::State<'_, DesignPreviews>, url: String) {
    if let Some(token) = token_from_url(&url) {
        previews.release(token);
    }
}
