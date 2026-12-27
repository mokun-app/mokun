//! Which kept runtimes are let go: the exited ones, and the unwanted ones once idle.

use std::time::Instant;

use super::Inner;
use crate::keep_alive_handover::ForegroundClaims;

/// Stops the runtimes that are no longer told to run, and the ones that exited (a crash is noted).
/// A live one the foreground has claimed is left for it to take over, one that holds work
/// (`holds_work`) stays until the watcher finds it done.
pub(super) async fn drop_stale(
    inner: &mut Inner,
    claims: &ForegroundClaims,
    keep: &[String],
    now: Instant,
) {
    let client = crate::runtime_pool::probe_client();
    let ids: Vec<String> = inner.running.keys().cloned().collect();
    for id in ids {
        let Some(background) = inner.running.get_mut(&id) else {
            continue;
        };
        let exited = background.process.try_exit_code().is_some();
        if !exited {
            if keep.contains(&id) || claims.covers(&background.path, background.surface) {
                continue;
            }
            let payload = background.process.payload();
            let working = match &client {
                Some(client) => {
                    crate::runtime_pool::holds_work(client, payload.port, &payload.token).await
                }
                None => true,
            };
            if working {
                continue;
            }
        }
        let Some(mut background) = inner.running.remove(&id) else {
            continue;
        };
        background.process.stop().await;
        // A joined runtime that ends when nobody needs it has not crashed.
        if exited && !background.process.is_attached() {
            inner
                .crashes
                .note_exit(&id, background.started.elapsed(), now);
        }
    }
}
