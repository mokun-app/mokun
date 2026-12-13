/**
 * What the edit session offers besides its drafts' getters and setters (`use-design-edit.ts`): start
 * an element or Fine-tune session, follow the element to a new selector, take unflushed drafts back,
 * step aside for a history step. Plain functions over the session's state; no hooks.
 */

import type { MutableRefObject } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { DesignEditTargetView } from "../domain/design-edit.js";
import type { DesignTweakValue, DesignTweakView } from "../domain/design-tweaks.js";
import { retargetEdit } from "./design-edit-drafts.js";
import type { DesignEditMode, WrittenRecord } from "./design-edit-flush.js";
import type { DesignEdit } from "./use-design-edit.js";
import { loadPageControls } from "./use-design-edit-page.js";
import type { EditPreviews } from "./use-design-edit-previews.js";
import { previewWrittenOnly, type OverlaySetters } from "./use-design-edit-session.js";

/** Everything the actions read and write of one session. */
export interface EditSessionContext {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  mode: DesignEditMode;
  target: DesignEditTargetView | null;
  tweaks: readonly DesignTweakView[];
  draftStyle: Readonly<Record<string, string>>;
  draftTweaks: Readonly<Record<string, DesignTweakValue>>;
  session: MutableRefObject<number>;
  modeNow: MutableRefObject<DesignEditMode>;
  knownAt: MutableRefObject<number | undefined>;
  record: MutableRefObject<WrittenRecord>;
  previews: EditPreviews;
  set: OverlaySetters & {
    setMode: (mode: DesignEditMode) => void;
    setTokensLoading: (loading: boolean) => void;
    setError: (error: string | null) => void;
  };
  /** Flush the drafts of the session that ends, then close it. */
  endSession: () => Promise<boolean>;
  /** End the overlay of written drafts (`applyWritten`: the element takes them as its own). */
  resetOverlay: (applyWritten: boolean) => void;
}

type Actions = Pick<
  DesignEdit,
  | "adoptInlineText"
  | "beginEdit"
  | "retarget"
  | "startTweaks"
  | "dropDrafts"
  | "rebase"
  | "patchImage"
>;

export function editActions(ctx: EditSessionContext): Actions {
  const { set, page } = ctx;
  /** Ends the session before (its drafts are flushed) and starts the next one; `then` fills it. */
  const start = (next: DesignEditMode, then: () => void): void => {
    void ctx.endSession();
    ctx.modeNow.current = next;
    ctx.knownAt.current = Math.max(ctx.knownAt.current ?? 0, page?.modifiedAt ?? 0) || undefined;
    set.setError(null);
    set.setMode(next);
    then();
  };
  /** The page's tokens load for the session that asked, while it is still the open one. */
  const loadControls = (setters: Parameters<typeof loadPageControls>[3]): void => {
    if (!page) return;
    const owner = ctx.session.current;
    void loadPageControls(ctx.chatStore, page, () => ctx.session.current === owner, setters);
  };
  return {
    adoptInlineText: (selector, text, runs) => {
      if (ctx.mode !== "editing" || ctx.target?.anchor.selector !== selector) return;
      set.setDraftText(text);
      if (runs) set.setDraftRuns(runs);
    },
    beginEdit: (picked) =>
      start("editing", () => {
        set.setTarget(picked);
        set.setDraftText(picked.text ?? "");
        set.setDraftRuns(picked.runs ?? null);
        // The colours offer the page's tokens; a page without them (or a failed read) just has none to offer.
        loadControls({
          setTokensLoading: set.setTokensLoading,
          setError: () => undefined,
          setTweaks: () => undefined,
          setTokens: set.setTokens
        });
      }),
    patchImage: (patch) => {
      const { target } = ctx;
      if (target?.image) set.setTarget({ ...target, image: { ...target.image, ...patch } });
    },
    retarget: (selector) =>
      retargetEdit({
        target: ctx.target,
        selector,
        style: ctx.draftStyle,
        previews: ctx.previews,
        setTarget: set.setTarget
      }),
    startTweaks: () => {
      if (!page) return;
      start("tweaking", () => {
        set.setTokensLoading(true);
        loadControls({
          setTokensLoading: set.setTokensLoading,
          setError: set.setError,
          setTweaks: set.setTweaks,
          setTokens: set.setTokens
        });
      });
    },
    dropDrafts: () => {
      const done = ctx.record.current.written;
      set.setDraftStyle({ ...done.style });
      set.setDraftTokens({ ...done.tokens });
      set.setDraftTweaks({ ...done.tweaks });
      set.setDraftText(done.text ?? ctx.target?.text ?? "");
      set.setDraftRuns(done.runs ? [...done.runs] : (ctx.target?.runs ?? null));
      previewWrittenOnly({
        done,
        target: ctx.target,
        tweaks: ctx.tweaks,
        tweakDrafts: ctx.draftTweaks,
        previews: ctx.previews
      });
    },
    rebase: (at) => {
      ctx.knownAt.current = at;
      if (ctx.mode !== "off") ctx.resetOverlay(false);
    }
  };
}
