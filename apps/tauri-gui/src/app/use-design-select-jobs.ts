/**
 * The select mode's Mokun jobs (`use-design-select.ts`): the quick edit of the pick as a job of its
 * element (`design-element-jobs.ts`), and what the page keeps outlined for the tags. The pick stays
 * while its request is open; what ends it when the runtime answers is the owner's (`release`).
 */

import { useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { uiText } from "../i18n/ui-text.js";
import type { ActionGuard } from "./design-action-target.js";
import { outlinedSelector, runQuickEditJob, type ElementJob } from "./design-element-jobs.js";
import type { DesignMomentClock } from "./design-moment-clock.js";
import { quickEditIds } from "./design-quick-edit.js";
import { useElementJobs } from "./use-design-element-jobs.js";
import type { DesignPicked } from "./use-design-select.js";
import type { DesignViewReader } from "./use-design-view.js";

export interface SelectJobs {
  jobs: readonly ElementJob[];
  cancelJob: (id: number) => void;
  /** The next click, pick or step: "Changed by Mokun" goes. */
  clearChanged: () => void;
  /** The element the page keeps outlined for the newest job's tag; null: none. */
  outlined: string | null;
  /** Sends the sentence for the pick; `release` ends the pick (by its id) once the runtime took the change over. */
  quickEdit: (
    sentence: string,
    chosen: (DesignPicked & { id: number }) | null,
    release: (id: number) => void
  ) => Promise<string | null>;
}

export function useSelectJobs(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string } | null;
  readView?: DesignViewReader | undefined;
  focusChat?: ((sessionId: string) => Promise<void>) | undefined;
  moments?: DesignMomentClock | undefined;
  turn?: { working: boolean; stop: () => void } | undefined;
  beginAction: () => ActionGuard;
  /** The runtime's answer the user should read (a sentence that went on as a chat turn). */
  setNotice: (text: string) => void;
}): SelectJobs {
  const { page } = input;
  const pageKey = page ? `${page.sessionId}/${page.ref}` : null;
  const quickIds = useMemo(quickEditIds, []);
  const elementJobs = useElementJobs({
    pageKey,
    working: input.turn?.working ?? false,
    stopTurn: input.turn?.stop ?? (() => undefined)
  });
  return {
    jobs: elementJobs.jobs,
    cancelJob: elementJobs.cancel,
    clearChanged: elementJobs.clearChanged,
    outlined: outlinedSelector(elementJobs.jobs),
    quickEdit: (sentence, chosen, release) => {
      if (!chosen || !page || !pageKey) return Promise.resolve(null);
      return runQuickEditJob({
        chatStore: input.chatStore,
        page,
        chosen,
        sentence,
        view: input.readView?.(),
        focusChat: input.focusChat,
        guard: input.beginAction(),
        ids: quickIds,
        moments: input.moments,
        pageKey,
        jobs: elementJobs,
        release: () => release(chosen.id),
        onSentToChat: () => input.setNotice(uiText("designRefine.quickEdit.sentToChat")),
        onApplied: () => input.setNotice(uiText("designRefine.quickEdit.applied"))
      });
    }
  };
}
