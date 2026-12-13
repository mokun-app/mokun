//! The IANA zone the local client schedules in. The webview reads it
//! (`Intl.DateTimeFormat().resolvedOptions().timeZone`) and hands it over; every
//! request to a runtime and every WebSocket upgrade carries it as
//! [`TIME_ZONE_HEADER`], so a schedule fires in the zone the person is in, not in
//! the runtime process's. Whether the zone exists is the runtime's call (it
//! ignores an unknown one); this only keeps a value that cannot smuggle another
//! header.

use std::sync::RwLock;

pub const TIME_ZONE_HEADER: &str = "X-Mokun-Time-Zone";

/// Longest IANA name is well below this; it bounds what a header may carry.
const MAX_ZONE_LEN: usize = 64;

static CURRENT: RwLock<Option<String>> = RwLock::new(None);

/// The zone as a header value, or nothing: IANA names are ASCII letters, digits and `/ _ - +`.
pub(crate) fn time_zone_header(raw: Option<&str>) -> Option<&str> {
    let zone = raw?.trim();
    let well_formed = !zone.is_empty()
        && zone.len() <= MAX_ZONE_LEN
        && zone
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '_' | '-' | '+'));
    well_formed.then_some(zone)
}

/// The zone the webview reported last, if any.
pub fn current() -> Option<String> {
    CURRENT
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

/// Keeps `raw` as the zone to send; `false` when it is not a usable header value.
pub fn remember(raw: &str) -> bool {
    let Some(zone) = time_zone_header(Some(raw)) else {
        return false;
    };
    *CURRENT
        .write()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(zone.to_owned());
    true
}

/// The webview's zone: at start, on focus, whenever it may have changed.
#[tauri::command]
pub async fn set_host_time_zone(time_zone: String) -> bool {
    remember(&time_zone)
}
