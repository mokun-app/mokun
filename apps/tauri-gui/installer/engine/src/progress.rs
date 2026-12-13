//! Progress reporting shared by the installer window and the in-app updater.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    /// Fetching packs over the network (in-app updates only).
    Download,
    /// Unpacking a changed component.
    Unpack,
    /// Hard-linking an unchanged component from the running version.
    Reuse,
    /// Writing the version record and switching the active version.
    Finish,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProgressEvent {
    pub phase: Phase,
    pub component: String,
    /// Bytes done / total across the whole operation (unpacked bytes for
    /// unpack and reuse, compressed bytes for download).
    pub done: u64,
    pub total: u64,
}

pub trait Progress: Sync {
    fn report(&self, event: ProgressEvent);

    /// Checked between files; returning true aborts with `Cancelled`.
    fn cancelled(&self) -> bool {
        false
    }
}

/// A progress sink that ignores everything (tests, headless runs).
pub struct Silent;

impl Progress for Silent {
    fn report(&self, _event: ProgressEvent) {}
}
