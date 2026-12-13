//! Platform-selected descendant cleanup. One guard type and one `prepare`
//! hook (unix only) so the sidecar owner stays platform-agnostic.

#[cfg(unix)]
pub use crate::process_linux::{prepare, ProcessGuard};
#[cfg(windows)]
pub use crate::process_windows::ProcessGuard;
