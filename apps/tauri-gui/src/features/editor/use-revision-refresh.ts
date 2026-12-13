/**
 * Re-reads the open files once the runtime's `workspaceFilesRevision` moves (debounced), and
 * once when a parked editor is shown again: the disk may have changed while it was away.
 */

import { useEffect, useRef } from "react";

/** @provenance design Lets a burst of file events settle into one re-read. */
const REFRESH_DEBOUNCE_MS = 150;

export function useRevisionRefresh(
  filesRevision: number,
  suspended: boolean,
  refresh: () => Promise<void>
): void {
  const seen = useRef(filesRevision);
  const wasSuspended = useRef(false);
  useEffect(() => {
    if (suspended) {
      wasSuspended.current = true;
      return;
    }
    if (filesRevision === seen.current && !wasSuspended.current) return;
    wasSuspended.current = false;
    seen.current = filesRevision;
    const timer = window.setTimeout(() => void refresh(), REFRESH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filesRevision, refresh, suspended]);
}
