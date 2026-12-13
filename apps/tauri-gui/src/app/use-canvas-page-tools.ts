/**
 * What the chat Canvas's HTML page needs from the app layer
 * (`CanvasPageTools`): native export, the chat's artifact folders as the
 * runtime lists them (their `exports` decide which formats a page offers) and
 * the page the model is writing now. The listing is read again when the pinned
 * file changes or a run starts or ends — a rewritten page can be a deck or a
 * film now. A code session has no chat artifact folders to list: its pages
 * carry no units, so no export is offered for them.
 */

import { useEffect, useMemo, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { readDesignPreviews, type DesignPreviewUnit } from "../domain/design-catalog.js";
import type { DesignExportArtifact } from "../domain/design-export.js";
import type { CanvasPageTools } from "../features/chat/use-canvas-html-page.js";
import { useDesignDraft } from "./use-design-live-views.js";

export function useCanvasPageTools(input: {
  chatStore: ChatStore;
  sessionId: string | null;
  /** Bumps when the pinned file changes on disk. */
  revision: number;
  generating: boolean;
  /** The session has chat artifact folders (the chat surface); false: no listing is read. */
  listsUnits: boolean;
  exportArtifact: DesignExportArtifact;
  /** The pinned page's route ref: its own draft is followed when several pages are being written. */
  pinnedRef?: string | null;
}): CanvasPageTools {
  const { chatStore, sessionId, revision, generating, listsUnits, exportArtifact } = input;
  const [listing, setListing] = useState<{
    sessionId: string;
    units: DesignPreviewUnit[];
  } | null>(null);
  useEffect(() => {
    if (!sessionId || !listsUnits) return;
    let cancelled = false;
    void chatStore.executeRaw("listChatArtifactPreviews", { sessionId }).then((outcome) => {
      if (cancelled || outcome.kind !== "ok") return;
      setListing({ sessionId, units: readDesignPreviews(outcome.result) });
    });
    return () => {
      cancelled = true;
    };
  }, [chatStore, sessionId, revision, generating, listsUnits]);
  const draft = useDesignDraft(chatStore, sessionId !== null, input.pinnedRef ?? null);
  const units = listing && listing.sessionId === sessionId ? listing.units : NO_UNITS;
  return useMemo(() => ({ exportArtifact, units, draft }), [exportArtifact, units, draft]);
}

const NO_UNITS: readonly DesignPreviewUnit[] = [];
