//! MCP Apps host pages (runtime `mcp/mcp-app-host-page.ts`) for the main webview.
//!
//! The runtime builds the whole page (view protocol, deny-by-default CSP,
//! opaque sandboxed inner iframe). The renderer cannot show it as an
//! `about:srcdoc` frame: that document inherits the app CSP, whose
//! `script-src 'self'` blocks the page's inline bootstrap. So the renderer
//! stages the page here and frames it from the `mokun-mcp-app:` scheme, a
//! network response with its own policy container:
//!
//! - one-time unguessable tokens, bounded count and size, nothing on disk;
//! - `Content-Security-Policy: sandbox allow-scripts` forces an opaque origin
//!   even if a caller forgets the iframe `sandbox` attribute, so the page
//!   can never reach the Tauri IPC (no `main` capability, no same origin);
//! - no caching, no referrer.
//!
//! The page talks to the renderer only by `postMessage`; tool calls and link
//! opens go through the renderer's existing IPC / opener paths.

use std::borrow::Cow;
use std::collections::VecDeque;
use std::sync::Mutex;

use tauri::http::{Request, Response, StatusCode};
use tauri::State;

/// URI scheme the main webview frames staged pages from.
pub const MCP_APP_SCHEME: &str = "mokun-mcp-app";
/// Pages held at once (one per visible view; older ones are evicted).
pub const MAX_STAGED_VIEWS: usize = 24;
/// Host page bound: a 512 KiB view + a 1 MiB result, JSON-escaped, plus slack.
pub const MAX_STAGED_BYTES: usize = 4 * 1024 * 1024;

/// Header set on every staged page — see the module docs.
pub const MCP_APP_RESPONSE_CSP: &str = "sandbox allow-scripts";

#[derive(Default)]
pub struct McpAppViews {
    pages: Mutex<VecDeque<(String, String)>>,
}

impl McpAppViews {
    pub fn stage(&self, html: String) -> Result<String, String> {
        if html.is_empty() || html.len() > MAX_STAGED_BYTES {
            return Err("the view page is empty or too large".to_owned());
        }
        let token = uuid::Uuid::new_v4().simple().to_string();
        let mut pages = self
            .pages
            .lock()
            .map_err(|_| "view store poisoned".to_owned())?;
        pages.push_back((token.clone(), html));
        while pages.len() > MAX_STAGED_VIEWS {
            pages.pop_front();
        }
        Ok(token)
    }

    pub fn page(&self, token: &str) -> Option<String> {
        let pages = self.pages.lock().ok()?;
        pages
            .iter()
            .find(|(candidate, _)| candidate == token)
            .map(|(_, html)| html.clone())
    }

    pub fn release(&self, token: &str) {
        if let Ok(mut pages) = self.pages.lock() {
            pages.retain(|(candidate, _)| candidate != token);
        }
    }
}

/// `mokun-mcp-app://localhost/<token>` (macOS/Linux) or the Windows
/// `http://mokun-mcp-app.localhost/<token>` form of the same scheme.
pub fn view_url(token: &str) -> String {
    if cfg!(windows) {
        format!("http://{MCP_APP_SCHEME}.localhost/{token}")
    } else {
        format!("{MCP_APP_SCHEME}://localhost/{token}")
    }
}

/// The token a staged-page URL path names (`/<32 hex>`), else None.
pub fn token_from_path(path: &str) -> Option<&str> {
    let token = path.trim_start_matches('/');
    (token.len() == 32 && token.bytes().all(|byte| byte.is_ascii_hexdigit())).then_some(token)
}

/// Scheme handler body: the staged page, or 404.
pub fn respond(views: &McpAppViews, request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let page = token_from_path(request.uri().path()).and_then(|token| views.page(token));
    let builder = Response::builder()
        .header("Cache-Control", "no-store")
        .header("Referrer-Policy", "no-referrer")
        .header("X-Content-Type-Options", "nosniff");
    match page {
        Some(html) => builder
            .status(StatusCode::OK)
            .header("Content-Type", "text/html; charset=utf-8")
            .header("Content-Security-Policy", MCP_APP_RESPONSE_CSP)
            .body(Cow::Owned(html.into_bytes())),
        None => builder
            .status(StatusCode::NOT_FOUND)
            .body(Cow::Borrowed(&b""[..])),
    }
    .unwrap_or_else(|_| Response::new(Cow::Borrowed(&b""[..])))
}

/// Stage a runtime-built host page; returns the URL the renderer frames.
#[tauri::command]
pub fn stage_mcp_app_view(views: State<'_, McpAppViews>, html: String) -> Result<String, String> {
    views.stage(html).map(|token| view_url(&token))
}

/// Drop a staged page when its view unmounts.
#[tauri::command]
pub fn release_mcp_app_view(views: State<'_, McpAppViews>, url: String) {
    if let Some(token) = url.rsplit('/').next().and_then(token_from_path) {
        views.release(token);
    }
}
