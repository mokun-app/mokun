/**
 * Undo / redo of the shown design page, whoever changed it last (the user's
 * Edit and Tweaks, a quick edit, a direct-manipulation gesture or a model
 * run): the runtime keeps one history per page (`designPageHistory`,
 * `undoDesignPage`, `redoDesignPage`, chat-scoped) and writes the earlier
 * state back as a change of its own. The client reads the two lists, names
 * the change a step takes (`expectedId`, so a step never lands on a change the
 * user did not see) and reads them again after every change of the page.
 *
 * `paused` says the verbs on the page wait (an earlier version or a draft on
 * screen, an open editor with unsaved changes): nothing is offered then, so
 * the shortcut and the menu entries are disabled by the same fact. A step
 * counts in `applied`: the surface loads its page again when it moves. The
 * Design preview and the chat Canvas share this hook.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import {
  historyReach,
  readDesignPageHistory,
  readDesignPageStepFailure,
  readDesignPageStepTime,
  stepFailureStalesHistory,
  type DesignPageChangeView,
  type DesignPageHistoryView
} from "../domain/design-page-history.js";
import { copiedFromText } from "../domain/artifact-provenance.js";
import { APP_SHORTCUTS, shortcutLabel } from "../application/app-menu-model.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import { designTargetKey, useActionTarget, useTargetLine } from "./design-action-target.js";
import { useDesignHistoryShortcut } from "./use-design-history-shortcut.js";
import { useClientCapabilities } from "./use-client-capabilities.js";
import type { DesignMomentClock } from "./design-moment-clock.js";

export type DesignHistoryDirection = "undo" | "redo";

export interface DesignPageHistory {
  /** The change Undo takes back; null: nothing to undo now (the entries are disabled). */
  undo: DesignPageChangeView | null;
  /** The change Redo re-applies; null: nothing to redo now. */
  redo: DesignPageChangeView | null;
  /** Unflushed edits wait: Undo takes those back first. */
  draftsPending: boolean;
  /**
   * Take the newest change back, or re-apply the one undone last. `expectedId` names the change an Undo
   * is meant for (the tag of a Mokun change): the runtime refuses it as stale once another change came after.
   */
  run: (direction: DesignHistoryDirection, expectedId?: string) => void;
  /** Counts the steps that landed: the shown page loads again whenever it moves. */
  applied: number;
  /** "Copied from …": how a copied page's history starts; null for a page that is no copy. */
  copiedFrom: string | null;
  /** The last step's failure on this page, in the runtime's words. */
  error: string | null;
  dismissError: () => void;
  /** The chords as this platform writes them (the menu entries show them). */
  shortcuts: { undo: string; redo: string };
}

export interface DesignPageHistoryInput {
  chatStore: ChatStore;
  /** The shown design page and its chat; null: no page, no history. */
  page: { sessionId: string; ref: string } | null;
  /** Changes whenever the page may have changed (its file time, a run starting or ending). */
  stamp: string;
  /** The verbs on the page wait: nothing is offered. */
  paused: boolean;
  /** This view is the one on screen: the chord is bound. */
  shortcut: boolean;
  /** Unflushed edits: Undo takes them back (the preview reverts) before it steps the history. */
  drafts?: { pending: boolean; drop: () => void } | undefined;
  /** A step landed: the page's modification time after it (an open editor takes it as its baseline). */
  onStep?: ((modifiedAtMs: number | undefined) => void) | undefined;
  /** Times a step until the preview shows it again (`history_painted`); absent: not timed. */
  moments?: DesignMomentClock | undefined;
}

/** The two lists of the page, read again whenever `stamp` moves; `reload` reads them now. */
function usePageHistoryLists(
  chatStore: ChatStore,
  page: DesignPageHistoryInput["page"],
  stamp: string
): { history: DesignPageHistoryView | null; reload: () => void } {
  const key = designTargetKey({ sessionId: page?.sessionId, ref: page?.ref });
  const [held, setHeld] = useState<{ key: string; history: DesignPageHistoryView | null } | null>(
    null
  );
  const latest = useRef(0);
  const sessionId = page?.sessionId;
  const ref = page?.ref;
  const read = useCallback((): void => {
    const call = ++latest.current;
    if (!sessionId || !ref) return;
    void chatStore
      .executeRaw("designPageHistory", { ref }, { sessionId })
      .then((outcome) => {
        if (call !== latest.current) return;
        setHeld({
          key: designTargetKey({ sessionId, ref }),
          history: outcome.kind === "ok" ? readDesignPageHistory(outcome.result) : null
        });
      })
      .catch(() => {
        if (call === latest.current) setHeld(null);
      });
  }, [chatStore, sessionId, ref]);
  // A newer read (or another page) makes an answer in flight outdated; the held lists name their page.
  useEffect(read, [read, stamp]);
  return { history: held && held.key === key ? held.history : null, reload: read };
}

export function useDesignPageHistory(input: DesignPageHistoryInput): DesignPageHistory {
  const { chatStore, page, stamp, paused } = input;
  const { platform } = useClientCapabilities();
  const key = designTargetKey({ sessionId: page?.sessionId, ref: page?.ref });
  const { history, reload } = usePageHistoryLists(chatStore, page, stamp);
  const reach = historyReach(history);
  const begin = useActionTarget(key);
  const line = useTargetLine(key);
  const setError = line.set;
  const [applied, setApplied] = useState(0);
  const stepping = useRef(false);
  const latest = useRef({
    page,
    reach,
    paused,
    onStep: input.onStep,
    moments: input.moments,
    drafts: input.drafts
  });
  latest.current = {
    page,
    reach,
    paused,
    onStep: input.onStep,
    moments: input.moments,
    drafts: input.drafts
  };

  const run = useCallback(
    (direction: DesignHistoryDirection, expectedId?: string): void => {
      if (direction === "undo" && expectedId === undefined && latest.current.drafts?.pending) {
        latest.current.drafts.drop();
        return;
      }
      const { page: current, reach: now, paused: waiting } = latest.current;
      const change =
        direction === "undo" && expectedId !== undefined
          ? { id: expectedId }
          : direction === "undo"
            ? now.undo
            : now.redo;
      if (!current || !change || waiting || stepping.current) return;
      stepping.current = true;
      const guard = begin();
      setError(null, guard);
      // The step is on screen once the surface loads the page again (`applied`).
      const timing = latest.current.moments?.begin("history_painted", {
        sessionId: current.sessionId,
        scope: `${current.sessionId}/${current.ref}`,
        variant: direction
      });
      void chatStore
        .executeRaw(
          direction === "undo" ? "undoDesignPage" : "redoDesignPage",
          { ref: current.ref, expectedId: change.id },
          { sessionId: current.sessionId }
        )
        .then((outcome) => {
          if (!guard.current()) {
            timing?.drop();
            return;
          }
          if (outcome.kind !== "ok") {
            timing?.failed();
            setError(outcome.message, guard);
            return;
          }
          const failure = readDesignPageStepFailure(outcome.result);
          if (failure) {
            timing?.failed();
            setError(failure.text ?? uiText("app.errors.requestFailed"), guard);
            if (stepFailureStalesHistory(failure)) reload();
            return;
          }
          latest.current.onStep?.(readDesignPageStepTime(outcome.result));
          setApplied((count) => count + 1);
          reload();
        })
        .catch((cause: unknown) => {
          timing?.failed();
          setError(unknownErrorMessage(cause), guard);
        })
        .finally(() => {
          stepping.current = false;
        });
    },
    [chatStore, begin, setError, reload]
  );

  const offered = {
    undo: paused ? null : reach.undo,
    redo: paused ? null : reach.redo,
    draftsPending: !paused && input.drafts?.pending === true,
    run
  };
  useDesignHistoryShortcut(offered, platform, input.shortcut);

  return {
    ...offered,
    applied,
    copiedFrom: history?.start?.lineage ? copiedFromText(history.start.lineage) : null,
    error: line.text,
    dismissError: () => setError(null),
    shortcuts: {
      undo: shortcutLabel(APP_SHORTCUTS.undo, platform),
      redo: shortcutLabel(APP_SHORTCUTS.redo, platform)
    }
  };
}

/** The bar's Undo and Redo; while Mokun works, a waiting one says why in its own name. */
export function historyBarButtons(history: DesignPageHistory, shown: boolean, working: boolean) {
  const reason = (
    step: unknown,
    name: "designRefine.history.undo" | "designRefine.history.redo"
  ): string | null =>
    step === null && working ? `${uiText(name)}: ${uiText("designRefine.history.working")}` : null;
  return {
    undo: shown
      ? {
          onUndo: () => history.run("undo"),
          disabled: history.undo === null,
          reason: reason(history.undo, "designRefine.history.undo")
        }
      : null,
    redo: shown
      ? {
          onRedo: () => history.run("redo"),
          disabled: history.redo === null,
          reason: reason(history.redo, "designRefine.history.redo")
        }
      : null
  };
}
