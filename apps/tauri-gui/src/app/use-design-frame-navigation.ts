/**
 * When the native Design preview frame navigates (`use-design-frame-loader.ts`):
 * only when the wanted page, version or draft is not what it shows, or the
 * shown file changed — a followed link is already there. While a draft shows,
 * its newer revisions load no more often than the draft minimum gap, with the
 * scroll kept.
 */

import { useEffect, useRef, type MutableRefObject } from "react";
import { draftReloadDelay } from "../domain/design-draft.js";
import type { FrameLoaderInput, FrameShowing } from "./use-design-frame-loader.js";

export type OpenFrame = (
  target: { sessionId: string; ref: string },
  version: string | null,
  keepScroll: boolean,
  restage?: boolean,
  draftRevision?: number | null
) => void;

/** What the frame shows, and the file state the last decision was made for. */
export interface FrameWanted {
  key: string | null;
  modifiedAt?: number | undefined;
}

export type FrameNavigation =
  | { kind: "clear" }
  | { kind: "keep" }
  | {
      kind: "open";
      target: { sessionId: string; ref: string };
      version: string | null;
      keepScroll: boolean;
      revision: number | null;
      /** The only news is a new write of the page on screen. */
      rewrite?: boolean;
    };

/**
 * The step the frame takes for what the host wants now. A draft is shown in
 * place of the page; the page itself shows again (loaded once more) when the
 * draft ends.
 */
export function frameNavigation(input: {
  wanted: FrameLoaderInput;
  previous: FrameWanted;
  showing: FrameShowing | null;
}): FrameNavigation {
  const { wanted, previous, showing } = input;
  const { draft = null, page, version, port, connectionId } = wanted;
  const target = draft ? { sessionId: draft.sessionId, ref: draft.ref } : page;
  const key = target ? `${target.sessionId}/${target.ref}` : null;
  if (!target || !key || !port || !connectionId) return { kind: "clear" };
  const modifiedAt = draft ? undefined : page?.modifiedAt;
  const changedFile = previous.key === key && previous.modifiedAt !== modifiedAt;
  const shown =
    showing !== null &&
    showing.connectionId === connectionId &&
    showing.key === key &&
    (draft ? showing.revision !== null : showing.revision === null && showing.version === version);
  if (shown && !changedFile) return { kind: "keep" };
  return {
    kind: "open",
    target: { sessionId: target.sessionId, ref: target.ref },
    version: draft ? null : version,
    keepScroll: showing?.key === key,
    revision: draft?.revision ?? null,
    ...(shown && !draft ? { rewrite: true } : {})
  };
}

export function useFrameNavigation(
  input: FrameLoaderInput,
  frame: {
    desired: MutableRefObject<FrameLoaderInput>;
    showing: MutableRefObject<FrameShowing | null>;
    lastDraftLoad: MutableRefObject<number | null>;
    open: OpenFrame;
    /** Nothing to show: drop the staged page and the frame. */
    clear: () => void;
  }
): void {
  const { desired, showing, lastDraftLoad, open, clear } = frame;
  const { port, connectionId, page, version } = input;
  const draft = input.draft ?? null;
  const pageKey = page ? `${page.sessionId}/${page.ref}` : null;
  const wantedKey = draft ? `${draft.sessionId}/${draft.ref}` : pageKey;
  const last = useRef<FrameWanted>({ key: null });

  useEffect(() => {
    const wanted = desired.current;
    const previous = last.current;
    const step = frameNavigation({ wanted, previous, showing: showing.current });
    if (step.kind === "open" && step.rewrite && wantedKey !== null) {
      const taken = wanted.writes?.takes(wantedKey, wanted.page?.modifiedAt) === true;
      // Another writer's change waits for the typing to end: `previous` stays, so it loads then.
      if (!taken && wanted.typing) return;
      if (taken) {
        last.current = { key: wantedKey, modifiedAt: wanted.page?.modifiedAt };
        return;
      }
    }
    last.current = {
      key: wantedKey,
      modifiedAt: wanted.draft ? undefined : wanted.page?.modifiedAt
    };
    if (step.kind === "clear") clear();
    else if (step.kind === "open") {
      open(step.target, step.version, step.keepScroll, false, step.revision);
    }
  }, [
    port,
    connectionId,
    wantedKey,
    draft === null,
    page?.modifiedAt,
    version,
    input.typing,
    open,
    clear
  ]);

  const revision = draft?.revision ?? null;
  useEffect(() => {
    const at = showing.current;
    if (revision === null || !at || at.revision === null || at.revision === revision) return;
    const timer = setTimeout(
      () => {
        const latest = desired.current.draft;
        if (latest) {
          open(
            { sessionId: latest.sessionId, ref: latest.ref },
            null,
            true,
            false,
            latest.revision
          );
        }
      },
      draftReloadDelay(lastDraftLoad.current, Date.now())
    );
    return () => clearTimeout(timer);
  }, [revision, open]);
}
