//! Answers of the `mokun-design:` and `mokun-media:` URI schemes.

use tauri::{AppHandle, Manager};

use crate::app_state::AppState;
use crate::{design_preview, desktop, media_stream};

/// One `mokun-design:` request: the staged page's folder, proxied to the
/// runtime's artifact route with the private token (`design_preview.rs`).
pub(crate) async fn design_preview_response(
    app: &AppHandle,
    webview_label: &str,
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    let previews = app.state::<design_preview::DesignPreviews>();
    let upstream = match design_preview::upstream_for(&previews, webview_label, request) {
        Ok(upstream) => upstream,
        Err(status) => return design_preview::respond(Err(status)),
    };
    let state = app.state::<AppState>();
    let answer = state
        .connections
        .artifact_response(
            &upstream.connection_id,
            &upstream.session_id,
            &upstream.relative_path,
            &upstream.query,
            design_preview::UPSTREAM_TIMEOUT_SECS,
        )
        .await
        .map_err(|_| tauri::http::StatusCode::BAD_GATEWAY);
    design_preview::respond(answer)
}

/// One `mokun-media:` request: main webview only, a staged token, answered
/// in byte ranges.
pub(crate) fn media_response(
    streams: &media_stream::MediaStreams,
    webview_label: &str,
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header, Response, StatusCode};
    let refuse = |status: StatusCode| {
        Response::builder()
            .status(status)
            .body(Vec::new())
            .expect("static response")
    };
    if webview_label != desktop::MAIN_WINDOW_LABEL {
        return refuse(StatusCode::FORBIDDEN);
    }
    let Some(path) =
        media_stream::token_from_path(request.uri().path()).and_then(|token| streams.path(token))
    else {
        return refuse(StatusCode::NOT_FOUND);
    };
    let Some(mime) = media_stream::media_mime(&path) else {
        return refuse(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    };
    let Ok(len) = std::fs::metadata(&path).map(|meta| meta.len()) else {
        return refuse(StatusCode::NOT_FOUND);
    };
    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let Some((start, end)) = media_stream::byte_range(range_header, len) else {
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{len}"))
            .body(Vec::new())
            .expect("static response");
    };
    let Ok(bytes) = media_stream::read_range(&path, start, end) else {
        return refuse(StatusCode::INTERNAL_SERVER_ERROR);
    };
    let partial = range_header.is_some() || end + 1 < len;
    Response::builder()
        .status(if partial {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        })
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, bytes.len().to_string())
        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"))
        .header(header::CACHE_CONTROL, "no-store")
        .body(bytes)
        .expect("media response")
}
