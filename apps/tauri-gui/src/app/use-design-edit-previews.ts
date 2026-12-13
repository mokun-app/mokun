/**
 * The live previews of Edit and Fine-tune (`use-design-edit.ts`): each source
 * of unsaved changes (the style draft, the raw tokens, every tweak) has its own
 * newest request, asked one after the other, latest wins; the answers of all
 * sources are merged into what the frame shows. A request can wait a moment
 * (a slider fires many). All of it belongs to one editing session: an answer
 * that lands after the session was closed is dropped.
 */

import { useCallback, useMemo, useRef, useState, type MutableRefObject } from "react";
import { mergePreviews } from "../domain/design-tweaks.js";
import type { DesignEditAnswer, DesignEditRequest } from "./design-edit-requests.js";

interface PreviewPart {
  css: string | null;
  attributes?: Record<string, string | null>;
}

export interface EditPreviews {
  /** The merged stylesheet and `<html>` attributes of every unsaved change; null: none. */
  css: string | null;
  attributes: Record<string, string | null> | null;
  /** Ask the runtime to preview `change` for `source`, after `waitMs` (0: now). */
  send: (source: string, change: DesignEditRequest, waitMs?: number) => void;
  /** Forget one source's preview (its last change was taken back); an answer still on its way is dropped. */
  clear: (source: string) => void;
  /** Drop what is queued and waiting, and wait for the request on its way. */
  settle: () => Promise<void>;
  /** Forget every preview (the session ended). */
  reset: () => void;
}

export function useEditPreviews(input: {
  ask: (change: DesignEditRequest) => Promise<DesignEditAnswer>;
  /** The editing session number; a preview of an older one is dropped. */
  session: MutableRefObject<number>;
  onError: (message: string) => void;
}): EditPreviews {
  const { ask, session, onError } = input;
  const [parts, setParts] = useState<Record<string, PreviewPart>>({});
  const pending = useRef(new Map<string, DesignEditRequest>());
  const waiting = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const inFlight = useRef<Promise<void> | null>(null);
  const cleared = useRef(new Set<string>());

  const drop = useCallback((): void => {
    pending.current.clear();
    for (const timer of waiting.current.values()) clearTimeout(timer);
    waiting.current.clear();
  }, []);

  // The newest callbacks: a queue that outlives a render still asks the page now shown.
  const latest = useRef({ ask, onError });
  latest.current = { ask, onError };

  // A request of an ended session may still be on its way when the next one
  // queues; the queue then restarts as soon as that one settles.
  const drain = useCallback((): void => {
    if (inFlight.current) return;
    const owner = session.current;
    inFlight.current = (async () => {
      while (pending.current.size > 0 && session.current === owner) {
        const [next] = pending.current;
        if (!next) break;
        pending.current.delete(next[0]);
        cleared.current.delete(next[0]);
        const answer = await latest.current.ask(next[1]);
        if (session.current !== owner) break;
        if (cleared.current.delete(next[0])) continue;
        if ("error" in answer) latest.current.onError(answer.error);
        else {
          const part = {
            css: answer.css,
            ...(answer.attributes ? { attributes: answer.attributes } : {})
          };
          setParts((prev) => ({ ...prev, [next[0]]: part }));
        }
      }
    })().finally(() => {
      inFlight.current = null;
      if (pending.current.size > 0) drain();
    });
  }, [session]);

  const enqueue = useCallback(
    (source: string, change: DesignEditRequest): void => {
      pending.current.set(source, change);
      drain();
    },
    [drain]
  );

  const send = useCallback(
    (source: string, change: DesignEditRequest, waitMs = 0): void => {
      const earlier = waiting.current.get(source);
      if (earlier) clearTimeout(earlier);
      if (waitMs <= 0) {
        enqueue(source, change);
        return;
      }
      waiting.current.set(
        source,
        setTimeout(() => {
          waiting.current.delete(source);
          enqueue(source, change);
        }, waitMs)
      );
    },
    [enqueue]
  );

  const clear = useCallback((source: string): void => {
    pending.current.delete(source);
    const earlier = waiting.current.get(source);
    if (earlier) clearTimeout(earlier);
    waiting.current.delete(source);
    cleared.current.add(source);
    setParts((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== source)));
  }, []);

  const settle = useCallback(async (): Promise<void> => {
    drop();
    await inFlight.current;
  }, [drop]);

  const reset = useCallback((): void => {
    drop();
    cleared.current.clear();
    setParts({});
  }, [drop]);

  const merged = useMemo(() => mergePreviews(Object.values(parts)), [parts]);
  return { css: merged.css, attributes: merged.attributes, send, clear, settle, reset };
}
