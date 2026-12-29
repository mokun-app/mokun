/**
 * What the chat Canvas adds to an HTML page beyond viewing it: comment pins on
 * its elements, its earlier versions, the selection card's Change tab (edit
 * mode, quick edit), Undo / Redo and the Design preview bar's improve request
 * — the Design preview's own hooks (`use-design-select.ts`,
 * `use-design-comments.ts`, `use-design-versions.ts`, `use-design-edit.ts`,
 * `useDesignPageRequest`) on the pinned page, so the pins, the version list
 * and the requests are the same runtime state in both places. Nothing is
 * stored or decided here. Every answer applies only while the page it was
 * asked for is still pinned (`design-action-target.ts`).
 *
 * Which of it a page has is its kind's row in `pageKinds` of
 * `contracts/ui-actions.json`, named by the runtime (`use-canvas-page-kind.ts`):
 * a page whose kind has no comments (any other repo page) has no review, and
 * Improve additionally needs the page's design `medium` in the listing.
 */

import { useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { pageOffersDesignWork, type DesignPreviewUnit } from "../domain/design-catalog.js";
import { pageDrift, type DriftUpdate } from "../domain/design-drift.js";
import { pageHas, type PageKind } from "../ui/actions/ui-page-kinds.js";
import { designTargetKey, useActionLines } from "./design-action-target.js";
import type { CanvasPageFacts } from "./use-canvas-page-kind.js";
import { useDesignComments, type DesignComments } from "./use-design-comments.js";
import { useDesignEdit, type DesignEdit } from "./use-design-edit.js";
import { useDesignActionGate } from "./use-design-live-views.js";
import {
  useDesignPageRequest,
  type DesignPageTarget,
  type DesignPreviewActions
} from "./use-design-preview-actions.js";
import { useDesignSelect, type DesignSelect } from "./use-design-select.js";
import { useDesignVersions, type DesignVersions } from "./use-design-versions.js";
import { useDesignPageHistory, type DesignPageHistory } from "./use-design-page-history.js";
import { useDesignView, type DesignViewTracker } from "./use-design-view.js";

export interface CanvasReview {
  /** The pinned page the review acts on. */
  target: DesignPageTarget;
  /** What the runtime says the page is; its row in `pageKinds` decides the tools below. */
  kind: PageKind;
  select: DesignSelect;
  comments: DesignComments;
  versions: DesignVersions;
  /** The selection card's Change tab (edit mode on the picked element); null: the kind has no `edit`. */
  edit: DesignEdit | null;
  /** Undo / redo of the page, whoever changed it last (⌘Z in the Canvas); null: the kind has no `edit`. */
  history: DesignPageHistory | null;
  /** Improve; null when the kind has no `improve` or the listing gives the page no design medium. */
  request: (() => void) | null;
  /** "Update pages" for a page whose design system changed; null when the page is current or the kind has no `improve`. */
  update: DriftUpdate | null;
  /** What the page shows (version, slide, film moment, device), kept by the Canvas for every request and pick. */
  view: DesignViewTracker;
  /** The last request's failure on this page, with its dismiss. */
  requestError: { text: string; dismiss: () => void } | null;
  /** A run is going in the chat: a request would queue behind it. */
  busy: boolean;
  /** The model is writing the page: nothing acts on it yet. */
  drafting: boolean;
}

const noFocus = async (): Promise<void> => undefined;

/** The line under the page: a refused request, else what the edit history could not do. */
function lineError(
  request: ReturnType<typeof useActionLines>["error"],
  history: ReturnType<typeof useDesignPageHistory> | null
): { text: string; dismiss: () => void } | null {
  if (request.text) return { text: request.text, dismiss: () => request.set(null) };
  return history?.error ? { text: history.error, dismiss: history.dismissError } : null;
}

/** The Canvas page's "Update pages": a restyle of the pinned page's design against what changed. */
function restyleUpdate(
  input: { units: readonly DesignPreviewUnit[]; generating: boolean },
  target: DesignPageTarget,
  request: DesignPreviewActions["request"],
  waiting: boolean
): DriftUpdate | null {
  const changed = pageDrift(input.units, target.sessionId, target.ref);
  if (!changed) return null;
  return {
    onClick: () => request("restyle", target, undefined, { changed }),
    disabled: input.generating || waiting
  };
}

export function useCanvasPageReview(input: {
  chatStore: ChatStore;
  sessionId: string | null;
  /** The pinned page as the runtime named it; null until it did, or for a file that is no page. */
  facts: CanvasPageFacts | null;
  /** The chat's page listing (`useCanvasPageTools`). */
  units: readonly DesignPreviewUnit[];
  /** Bumps when the pinned file changes on disk: the version list follows it. */
  revision: number;
  /** `workspaceFilesRevision`: pins changed elsewhere are read again. */
  filesRevision: number;
  generating: boolean;
  drafting: boolean;
  /** The Canvas is the companion on screen: it owns ⌘Z. */
  visible: boolean;
  /** The composer's adopter (the select mode's Ask tab, which the Canvas does not offer). */
  adoptReference: (result: unknown) => { ok: true } | { ok: false; reason: string };
}): CanvasReview | undefined {
  const { chatStore, sessionId, facts } = input;
  const kind = facts?.kind ?? null;
  const reviews = pageHas(kind, "comment");
  const edits = pageHas(kind, "edit");
  const page = facts && reviews ? facts.ref : null;
  const target = useMemo(
    () => (sessionId && page ? { sessionId, ref: page } : null),
    [sessionId, page]
  );
  const view = useDesignView();
  // The Canvas's card has no Ask tab: a pick here is always one element.
  const select = useDesignSelect({
    chatStore,
    page: target,
    adoptReference: input.adoptReference,
    collect: false
  });
  const comments = useDesignComments({
    chatStore,
    sessionId: target?.sessionId ?? null,
    pageRef: target?.ref ?? null,
    revision: input.filesRevision,
    working: input.generating
  });
  const versions = useDesignVersions({
    chatStore,
    page: target ? { ...target, modifiedAt: input.revision } : null
  });
  // An edit names the write time the runtime read the page at.
  const edit = useDesignEdit({
    chatStore,
    page: target && edits && facts ? { ...target, modifiedAt: facts.modifiedAtMs } : null
  });
  // A page being written or an earlier version on screen is not picked from, and has no history to step.
  const waiting = input.drafting || versions.shown !== null;
  const gated = useDesignActionGate(waiting, select, edit, { editOnPick: edits });
  const history = useDesignPageHistory({
    chatStore,
    page: edits ? target : null,
    stamp: `${input.revision}:${input.filesRevision}:${input.generating}`,
    paused: waiting,
    shortcut: input.visible,
    // A step rewrote the page: the next edit names its write time.
    onStep: (at) => {
      if (at !== undefined) edit.rebase(at);
    }
  });
  const lines = useActionLines(
    designTargetKey({ sessionId, ref: target?.ref ?? null, version: versions.shown })
  );
  const { request } = useDesignPageRequest({
    chatStore,
    focusChat: noFocus,
    lines,
    readView: view.read
  });
  const offered =
    pageHas(kind, "improve") &&
    target !== null &&
    pageOffersDesignWork(input.units, target.sessionId, target.ref);

  if (!target || !kind) return undefined;
  return {
    target,
    kind,
    select: { ...select, ...gated },
    comments,
    versions,
    edit: edits ? edit : null,
    history: edits ? history : null,
    view,
    request: offered ? () => request("improve", target) : null,
    update: offered ? restyleUpdate(input, target, request, waiting) : null,
    requestError: lineError(lines.error, edits ? history : null),
    busy: input.generating,
    drafting: input.drafting
  };
}
