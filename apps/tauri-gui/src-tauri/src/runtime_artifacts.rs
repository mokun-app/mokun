//! The runtime's artifact route: a chat file, or an export of it (`?export=`,
//! runtime `ipc/artifact-export-route.ts`). The runtime owns authorization and
//! path validation; this only moves bytes and the headers it reports.

use std::time::Duration;

use super::{validate_session_id, with_client_headers, ConnectionError, ConnectionManager};
use crate::artifact_preview::{is_video_export, ExportOptions};

/// The runtime's deadline for one long render job (`LONG_RENDER_DEADLINE_MS`,
/// `tools/browser-verify/render-page.ts`), pinned by `contracts/client-transport-limits.json`.
pub const RENDER_JOB_DEADLINE: Duration = Duration::from_millis(1_800_000);

/// A recording films, then encodes, before its first byte, each under that deadline.
pub const RECORDING_WAIT: Duration = RENDER_JOB_DEADLINE.saturating_mul(2);

/// How long to wait for the answer: a still renders in Chromium first (a PDF of
/// a long deck), a plain file does not render at all.
pub(crate) fn answer_wait(export: Option<&str>) -> Duration {
    match export {
        Some(format) if is_video_export(format) => RECORDING_WAIT,
        Some(_) => Duration::from_secs(180),
        None => Duration::from_secs(60),
    }
}

/// One answer of the runtime's artifact route, whatever its status.
#[derive(Debug, Clone)]
pub struct ArtifactResponse {
    pub status: u16,
    pub content_type: String,
    /// The runtime's `Content-Security-Policy` (HTML pages carry the artifact viewer policy).
    pub csp: Option<String>,
    /// The runtime's report-only remark on a finished export (`X-Mokun-Export-Note`).
    pub export_note: Option<String>,
    /// The same remark as a sentence in the UI language, percent-encoded as sent
    /// (`X-Mokun-Export-Note-Text`).
    pub export_note_text: Option<String>,
    pub body: Vec<u8>,
}

/// Exactly one `/` joins the session id and the ref: the runtime rejects an
/// empty path segment. Each ref segment is percent-encoded.
pub(crate) fn artifact_url(
    port: u16,
    session_id: &str,
    relative_path: &str,
    query: &[(&str, String)],
) -> Result<reqwest::Url, ConnectionError> {
    let mut url = reqwest::Url::parse(&format!("http://127.0.0.1:{port}/api/artifacts"))
        .map_err(|error| ConnectionError::Http(error.to_string()))?;
    {
        let mut segments = url
            .path_segments_mut()
            .map_err(|_| ConnectionError::Http("invalid artifact url".into()))?;
        segments.push(session_id);
        segments.extend(relative_path.split('/'));
    }
    for (name, value) in query {
        url.query_pairs_mut().append_pair(name, value);
    }
    Ok(url)
}

impl ConnectionManager {
    /// Fetch a session-scoped artifact through the runtime's artifact service.
    /// The runtime remains the authorization and path-validation owner.
    /// `export` asks the runtime for a download (`?export=pdf|png|html|zip|…`,
    /// runtime `ipc/artifact-export-route.ts`) instead of the file itself;
    /// `options` are a recording's length, frame rate and device view.
    pub async fn fetch_artifact(
        &self,
        connection_id: &str,
        session_id: &str,
        relative_path: &str,
        export: Option<&str>,
        options: &ExportOptions,
    ) -> Result<(String, Vec<u8>), ConnectionError> {
        let answer = self
            .fetch_artifact_answer(connection_id, session_id, relative_path, export, options)
            .await?;
        Ok((answer.content_type, answer.body))
    }

    /// [`Self::fetch_artifact`] with the whole answer, for an export that
    /// reports back what the runtime said about it.
    pub async fn fetch_artifact_answer(
        &self,
        connection_id: &str,
        session_id: &str,
        relative_path: &str,
        export: Option<&str>,
        options: &ExportOptions,
    ) -> Result<ArtifactResponse, ConnectionError> {
        let mut query: Vec<(&str, String)> = Vec::new();
        if let Some(format) = export {
            query.push(("export", format.to_owned()));
            if let Some(seconds) = options.duration {
                query.push(("duration", seconds.to_string()));
            }
            if let Some(fps) = options.fps {
                query.push(("fps", fps.to_string()));
            }
            if let Some(device) = options.device.as_deref() {
                query.push(("device", device.to_owned()));
            }
        }
        let response = self
            .artifact_response(
                connection_id,
                session_id,
                relative_path,
                &query,
                answer_wait(export).as_secs(),
            )
            .await?;
        if !(200..300).contains(&response.status) {
            return Err(ConnectionError::Http(format!(
                "artifact request failed with status {}",
                response.status
            )));
        }
        Ok(response)
    }

    /// `GET /api/artifacts/<session>/<ref>?<query>` with the private token,
    /// answered whatever its status (the design preview scheme forwards a
    /// refusal as such). The runtime owns authorization and path validation.
    pub async fn artifact_response(
        &self,
        connection_id: &str,
        session_id: &str,
        relative_path: &str,
        query: &[(&str, String)],
        timeout_secs: u64,
    ) -> Result<ArtifactResponse, ConnectionError> {
        validate_session_id(session_id)?;
        let (port, token, ui_locale) = self.client_context(connection_id).await?;
        let url = artifact_url(port, session_id, relative_path, query)?;
        let get = self.http().get(url).header("X-Mokun-Token", token);
        let response = with_client_headers(get, ui_locale.as_deref())
            .timeout(Duration::from_secs(timeout_secs))
            .send()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?;
        let header = |name: reqwest::header::HeaderName| {
            response
                .headers()
                .get(name)
                .and_then(|value| value.to_str().ok())
                .map(str::to_owned)
        };
        let status = response.status().as_u16();
        let content_type = header(reqwest::header::CONTENT_TYPE).unwrap_or_default();
        let csp = header(reqwest::header::CONTENT_SECURITY_POLICY);
        let export_note = header(reqwest::header::HeaderName::from_static(
            "x-mokun-export-note",
        ));
        let export_note_text = header(reqwest::header::HeaderName::from_static(
            "x-mokun-export-note-text",
        ));
        let body = response
            .bytes()
            .await
            .map_err(|error| ConnectionError::Http(error.to_string()))?
            .to_vec();
        Ok(ArtifactResponse {
            status,
            content_type,
            csp,
            export_note,
            export_note_text,
            body,
        })
    }
}

#[cfg(test)]
#[path = "runtime_artifacts_test.rs"]
mod tests;
