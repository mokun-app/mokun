/**
 * What kind of page the Canvas has pinned, as the runtime names it
 * (`canvasPageKind`): the one place a Canvas surface learns which tools the
 * page has (`pageKinds` of `contracts/ui-actions.json`, `ui/actions/ui-page-kinds.ts`).
 * Nothing here looks at the path beyond writing it as the ref the runtime
 * reads: an absolute workspace path as its `@fs/` route, a chat ref as it is.
 * The answer is read again when the pinned file changes, and until it
 * arrives the page has no tools.
 */

import { useEffect, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { artifactRouteRef } from "../application/artifact-catalog.js";
import { isRecord } from "../domain/is-record.js";
import { isPageKind, type PageKind } from "../ui/actions/ui-page-kinds.js";

/** The kind of the pinned page and its write time, the baseline an edit of it names. */
export interface CanvasPageFacts {
  /** The ref the review and the edits address the page by. */
  ref: string;
  kind: PageKind;
  modifiedAtMs: number;
}

/** The ref the runtime reads a pinned file by; null for anything but an HTML page or a PowerPoint file. */
export function canvasPageRef(path: string | null): string | null {
  return path !== null && /\.(?:html?|pptx)$/i.test(path) ? artifactRouteRef(path) : null;
}

function readFacts(ref: string, result: unknown): CanvasPageFacts | null {
  if (!isRecord(result) || result.success !== true) return null;
  const { kind, modifiedAtMs } = result;
  return isPageKind(kind) && typeof modifiedAtMs === "number" ? { ref, kind, modifiedAtMs } : null;
}

export function useCanvasPageKind(input: {
  chatStore: ChatStore;
  sessionId: string | null;
  /** The pinned file as the Canvas has it (a chat ref or an absolute path). */
  path: string | null;
  /** Bumps when the pinned file changes on disk or a run starts or ends: the answer is read again. */
  stamp: string;
}): CanvasPageFacts | null {
  const { chatStore, sessionId, path, stamp } = input;
  const ref = canvasPageRef(path);
  const key = sessionId && ref ? `${sessionId}\n${ref}` : null;
  const [answer, setAnswer] = useState<{ key: string; facts: CanvasPageFacts | null } | null>(null);
  useEffect(() => {
    if (!sessionId || !ref || !key) return;
    let cancelled = false;
    void chatStore.executeRaw("canvasPageKind", { ref }, { sessionId }).then((outcome) => {
      if (cancelled) return;
      setAnswer({ key, facts: outcome.kind === "ok" ? readFacts(ref, outcome.result) : null });
    });
    return () => {
      cancelled = true;
    };
  }, [chatStore, sessionId, ref, key, stamp]);
  // An answer for another page is none: its tools never apply to this one.
  return answer !== null && answer.key === key ? answer.facts : null;
}
