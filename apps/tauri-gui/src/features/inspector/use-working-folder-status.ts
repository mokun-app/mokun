/**
 * The displayed chat's working-folder status (`workingFolderStatus`): read when
 * the panel opens, when the chat or its folder changes, on the runtime's
 * `workspaceFilesRevision` (debounced) and when a turn ends. A failed read keeps
 * what is shown; an answer for a chat that is no longer displayed is dropped.
 * A change that appears while the panel is open is reported as `fresh` and
 * flashes for a moment.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  freshChangePath,
  type FolderChange,
  type WorkingFolderStatus
} from "../../domain/working-folder.js";

/**
 * Coalesces a burst of file-revision moves (a turn writing many files) into one read.
 * @provenance design
 */
const REFRESH_DEBOUNCE_MS = 150;
/**
 * Long enough to catch the eye on the row that just appeared, short enough to be gone before the next.
 * @provenance design
 */
const HIGHLIGHT_MS = 1800;

export interface WorkingFolderStatusView {
  /** `undefined` until the first answer for this chat and folder; `null` = no folder attached. */
  status: WorkingFolderStatus | null | undefined;
  fresh: { path: string; nonce: number } | null;
  highlightPath: string | null;
  refresh: () => void;
}

interface Answer {
  scope: string;
  status: WorkingFolderStatus | null;
}

export function useWorkingFolderStatus(input: {
  fetchStatus: () => Promise<WorkingFolderStatus | null>;
  sessionId: string | null;
  /** The chat's folder as the runtime snapshot shows it: a new value re-reads the status. */
  folderPath: string | null;
  filesRevision: number;
  generating: boolean;
}): WorkingFolderStatusView {
  const { fetchStatus, sessionId, folderPath, filesRevision, generating } = input;
  const scope = `${sessionId ?? ""}\u0000${folderPath ?? ""}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [fresh, setFresh] = useState<{ path: string; nonce: number } | null>(null);
  const [highlightPath, setHighlightPath] = useState<string | null>(null);
  const request = useRef(0);
  const prior = useRef<{ scope: string; changes: readonly FolderChange[] } | null>(null);
  const highlightTimer = useRef<number | undefined>(undefined);

  const load = useCallback(async (): Promise<void> => {
    const sequence = ++request.current;
    let status: WorkingFolderStatus | null;
    try {
      status = await fetchStatus();
    } catch {
      return;
    }
    if (sequence !== request.current) return;
    const before = prior.current?.scope === scope ? prior.current.changes : null;
    prior.current = { scope, changes: status?.changes ?? [] };
    const path = status ? freshChangePath(before, status.changes) : null;
    setAnswer({ scope, status });
    if (path === null) return;
    setFresh({ path, nonce: Date.now() });
    setHighlightPath(path);
    window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightPath(null), HIGHLIGHT_MS);
  }, [fetchStatus, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  const firstRevision = useRef(filesRevision);
  useEffect(() => {
    if (filesRevision === firstRevision.current) return;
    firstRevision.current = filesRevision;
    const timer = window.setTimeout(() => void load(), REFRESH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filesRevision, load]);

  const wasGenerating = useRef(generating);
  useEffect(() => {
    if (wasGenerating.current && !generating) void load();
    wasGenerating.current = generating;
  }, [generating, load]);

  useEffect(() => () => window.clearTimeout(highlightTimer.current), []);

  return {
    status: answer?.scope === scope ? answer.status : undefined,
    fresh,
    highlightPath,
    refresh: () => void load()
  };
}
