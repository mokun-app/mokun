/**
 * The end of the page source Mokun is writing, for the generating stage's code
 * panel: the way the Mac's draft-source model follows it. A new revision (or
 * more characters) of the draft asks the scheme again, no more often than the
 * runtime builds one (`DESIGN_DRAFT_MIN_INTERVAL_MS`); the newest answer
 * replaces the last, and a failed ask keeps it. Nothing is asked without a draft.
 */

import { useEffect, useRef, useState } from "react";
import { DESIGN_DRAFT_MIN_INTERVAL_MS } from "@mokun/runtime/design-preview-agent";

import type { DraftSource } from "../features/design/design-generating-source-flow.js";
import { designDraftSourceUrl } from "../domain/design-draft-source-url.js";

async function fetchText(url: string, signal: AbortSignal): Promise<string | null> {
  const response = await fetch(url, { signal, cache: "no-store" });
  return response.ok ? await response.text() : null;
}

export function useDesignDraftSource(
  frameSrc: string | null,
  draft: { ref: string; revision: number; chars?: number } | null,
  ask: (url: string, signal: AbortSignal) => Promise<string | null> = fetchText
): DraftSource | null {
  const url = designDraftSourceUrl(frameSrc);
  const ref = draft?.ref ?? null;
  const revision = draft?.revision ?? null;
  const chars = draft?.chars ?? 0;
  const [source, setSource] = useState<DraftSource | null>(null);
  const lastStart = useRef<number | null>(null);

  useEffect(() => {
    if (!url || ref === null) {
      lastStart.current = null;
      setSource(null);
      return;
    }
    const abort = new AbortController();
    const wait =
      lastStart.current === null
        ? 0
        : Math.max(0, lastStart.current + DESIGN_DRAFT_MIN_INTERVAL_MS - Date.now());
    const timer = window.setTimeout(() => {
      lastStart.current = Date.now();
      ask(url, abort.signal)
        .then((tail) => {
          if (tail !== null && !abort.signal.aborted) setSource({ ref, tail, chars });
        })
        // A failed ask keeps the last source; the next revision asks again.
        .catch(() => undefined);
    }, wait);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [url, ref, revision, chars, ask]);

  // Another page's source is never shown under this one.
  useEffect(() => setSource(null), [url, ref]);
  return source;
}
