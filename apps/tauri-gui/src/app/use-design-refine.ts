/**
 * The Design preview's refine loop on the shown page, besides the select
 * card's edit view: undo / redo of whoever changed it last (`use-design-page-history.ts`)
 * and the page agent's direct-manipulation gestures
 * (`use-design-direct-edit.ts`). Both write through Edit's baseline
 * (`use-design-edit.ts`), so the editor, a gesture and a history step never
 * name a page state the others already moved on from; both load the frame
 * again where the page's listing cannot show the write (`reload`, set once the
 * frame exists).
 */

import { useEffect, useRef } from "react";
import type { ChatStore } from "../application/chat-store.js";
import type { DesignMomentClock } from "./design-moment-clock.js";
import type { DesignDirectEdit } from "./use-design-direct-edit.js";
import { useDesignDirectEdit } from "./use-design-direct-edit.js";
import { useDesignImageControls, type DesignImageControls } from "./use-design-image-controls.js";
import type { DesignEdit } from "./use-design-edit.js";
import { useDesignPageHistory, type DesignPageHistory } from "./use-design-page-history.js";
import type { DesignSelect } from "./use-design-select.js";

export interface DesignRefine {
  history: DesignPageHistory;
  direct: DesignDirectEdit;
  /** What the picked image's controls do (the bar and the panel share them). */
  image: DesignImageControls;
  /** What the frame takes besides Edit's live preview: the gestures, and the saved rules of the last one. */
  frameProps: {
    directEdit: boolean;
    onDirectEdit: DesignDirectEdit["onDirectEdit"];
    previewCss: string | null;
  };
  /** The frame's reload; called once per render with the frame that exists then. */
  bindReload: (reload: () => void) => void;
}

export function useDesignRefine(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  /** The design's files revision and whether a run is going: the history is read again when they move. */
  filesRevision: number;
  working: boolean;
  /** An earlier version or a draft is on screen: nothing acts on the page. */
  blocked: boolean;
  select: Pick<DesignSelect, "selection" | "unreachable" | "reselect" | "done">;
  edits: Pick<
    DesignEdit,
    | "mode"
    | "target"
    | "draftText"
    | "draftRuns"
    | "typing"
    | "previewCss"
    | "directEdit"
    | "patchImage"
    | "rebase"
    | "hasDrafts"
    | "dropDrafts"
  >;
  /** The design's board has the keys (it is up, no page over it): ⌘Z is the board editor's. */
  boardOwnsHistory?: boolean | undefined;
  /** The shown file is one a link led to: no listed time shows its writes landing. */
  linked: boolean;
  /** Times the steps and gestures until the preview shows them; absent: not timed. */
  moments?: DesignMomentClock | undefined;
}): DesignRefine {
  const { page, select, edits } = input;
  const reload = useRef<() => void>(() => undefined);
  const reloadFrame = (): void => reload.current();

  const history = useDesignPageHistory({
    chatStore: input.chatStore,
    page: page ? { sessionId: page.sessionId, ref: page.ref } : null,
    stamp: `${page?.modifiedAt ?? 0}:${input.filesRevision}:${input.working}`,
    paused: input.blocked,
    shortcut: page !== null && input.boardOwnsHistory !== true,
    drafts: { pending: edits.hasDrafts, drop: edits.dropDrafts },
    onStep: (at) => {
      if (at !== undefined) edits.rebase(at);
      // The page was rewritten and loads again: the selected element's facts are outdated.
      select.done();
    },
    moments: input.moments
  });
  // A step rewrote the file: the frame loads it again where the reader is.
  const stepped = history.applied;
  useEffect(() => {
    if (stepped > 0) reload.current();
  }, [stepped]);

  const direct = useDesignDirectEdit({
    page,
    selected: select.selection !== null && !select.unreachable,
    typing: edits.typing,
    blocked: input.blocked,
    write: edits.directEdit,
    reselect: select.reselect,
    reload: reloadFrame,
    reloadAfterWrite: input.linked,
    moments: input.moments
  });
  const image = useDesignImageControls({ chatStore: input.chatStore, page, direct, edits });
  return {
    history,
    direct,
    image,
    frameProps: {
      directEdit: direct.enabled,
      onDirectEdit: direct.onDirectEdit,
      previewCss: edits.previewCss ?? direct.css
    },
    bindReload: (next) => {
      reload.current = next;
    }
  };
}
