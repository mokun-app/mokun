/**
 * The chat Canvas's review controls over a page whose kind has them: Comment,
 * the entries it adds to the "…" menu (Improve, Undo / Redo, History), the pins
 * and versions panels, the history banner and the selection card (the comment form,
 * `DesignSelectBody`). State and requests are the Design preview's
 * own (`CanvasReview`, `app/use-canvas-page-review.ts`); the rows, panels and
 * card are its components, so the wording and the behaviour are written once.
 * Nothing here decides anything: an action the runtime did not offer for the
 * page is simply absent.
 */

import { layers } from "../../ui/theme/tokens.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import type { CSSProperties, ReactNode } from "react";
import {
  designCommentsPanel,
  designHistoryBanner,
  formatDesignTime
} from "../../app/design-preview-panels.js";
import type { CanvasReview } from "../../app/use-canvas-page-review.js";
import { pinFormFor } from "../../app/use-design-comments.js";
import { frameEditingProps } from "../../app/use-design-edit.js";
import { stepHistory } from "../../app/use-design-history-shortcut.js";
import { designBlockedReason } from "../../app/use-design-live-views.js";
import type { DesignMotionMoments } from "../../app/use-design-motion.js";
import type { DesignFrame } from "../../app/use-design-frame.js";
import { menuSurfaceStyle, type MenuEntry } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { DesignCommentButton } from "../design/DesignCommentButton.js";
import { withHistoryEntries } from "../design/design-history-menu.js";
import { jobMenuEntries, overflowMenuEntries } from "../design/design-preview-menus.js";
import { DesignSelectBar } from "../design/DesignSelectBar.js";
import { DesignSelectCard, type SelectCardPlacement } from "../design/DesignSelectCard.js";
import { DesignVersionsPanel } from "../design/DesignVersionsPanel.js";
import type { DesignPreviewFrameProps } from "../design/DesignPreviewFrame.js";
import type { ArtifactPageReview } from "../inspector/ArtifactPageFrame.js";

/** Floating panels hang under the header's right edge, over the page. */
const PANEL_SLOT_STYLE: CSSProperties = {
  position: "absolute",
  top: 0,
  insetInlineEnd: 8,
  zIndex: layers.sticky
};

/** What the frame is told: the pick mode, the pins' markers, the card's element, the version shown. */
export function canvasReviewFrame(
  review: CanvasReview,
  moments: DesignMotionMoments
): ArtifactPageReview {
  const { select } = review;
  return {
    mode: select.agentMode,
    markers: review.comments.markers,
    selection: select.selection?.target.anchor.selector ?? null,
    version: review.versions.shown,
    syncEpoch: select.syncEpoch,
    ...(review.edit ? { editing: frameEditingProps(review.edit) } : {}),
    onPicked: (message) => {
      moments.capture();
      select.adoptPicked(message);
    },
    onPickRefused: select.refuse,
    onEscape: () => closeReviewLayer(review),
    onFollow: review.versions.showCurrent,
    onHistoryKey: (direction) => {
      if (review.history) stepHistory(review.history, direction);
    }
  };
}

/** Why the verbs that act on the page wait, if they do. */
export function reviewBlockedReason(review: CanvasReview): string | null {
  return designBlockedReason(review.versions.shown !== null, review.drafting);
}

/** Improve, Undo / Redo and History of the page, for the Canvas's "…" menu. */
export function canvasReviewEntries(review: CanvasReview): MenuEntry[] {
  const jobs = jobMenuEntries({
    busy: review.busy,
    blocked: reviewBlockedReason(review),
    improve: review.request ?? undefined
  });
  return withHistoryEntries(
    [
      ...jobs,
      ...(jobs.length > 0 ? [{ kind: "separator" as const, id: "jobs-gap" }] : []),
      ...overflowMenuEntries({ history: review.versions.toggle })
    ],
    review.history
  );
}

/** Comment mode on or off; starting it first ends the Canvas's other pick mode (`onStart`). */
function toggleComment(review: CanvasReview, onStart: () => void): void {
  if (review.select.intent === "comment") {
    review.select.stop();
    return;
  }
  onStart();
  review.select.start("comment");
}

/** Comment (comment mode): the one element tool of a page that keeps comments, as the bar's button and as its row in "…". */
export function canvasReviewTool(input: {
  mode: ThemeMode;
  review: CanvasReview;
  onStart: () => void;
}): { node: ReactNode; rows: MenuEntry[] } {
  const { mode, review } = input;
  const blocked = reviewBlockedReason(review);
  return {
    node: (
      <DesignCommentButton
        mode={mode}
        count={review.comments.pins.pins.filter((pin) => !pin.resolved).length}
        pressed={review.select.intent === "comment"}
        disabledReason={blocked}
        onClick={() => toggleComment(review, input.onStart)}
      />
    ),
    rows: [
      {
        kind: "item",
        id: "comment",
        label: uiAction("design.comment").label,
        icon: uiAction("design.comment").glyph,
        disabled: blocked !== null,
        onSelect: () => toggleComment(review, input.onStart)
      }
    ]
  };
}

/** The history banner while an earlier version is on screen. */
export function canvasReviewBanner(mode: ThemeMode, review: CanvasReview): ReactNode {
  return designHistoryBanner(mode, review.versions);
}

/** The one floating panel: the versions while History is open, else the pins while commenting. */
export function canvasReviewPanel(mode: ThemeMode, review: CanvasReview): ReactNode {
  const { versions, comments, select } = review;
  const panel = versions.open ? (
    <DesignVersionsPanel
      mode={mode}
      versions={versions}
      formatTime={formatDesignTime}
      copiedFrom={review.history?.copiedFrom}
    />
  ) : select.intent === "comment" ? (
    <div style={{ ...menuSurfaceStyle(mode), padding: 0, height: 420, display: "flex" }}>
      {designCommentsPanel(mode, comments, { working: false, onClose: select.stop })}
    </div>
  ) : null;
  return panel ? <div style={PANEL_SLOT_STYLE}>{panel}</div> : null;
}

/** The comment card next to the picked element (on a film page, the pin keeps the film's moment). */
export function canvasReviewOverlay(input: {
  mode: ThemeMode;
  review: CanvasReview;
  moments: DesignMotionMoments;
  live: DesignFrame["selectionRect"];
}): DesignPreviewFrameProps["overlay"] {
  const { mode, review, moments, live } = input;
  const selection = review.select.selection;
  if (!selection) return null;
  const anchor = selection.target.anchor;
  const placement = (
    fitted: SelectCardPlacement["fitted"],
    viewport: SelectCardPlacement["viewport"]
  ) => ({
    rect: live?.rect ?? anchor.rect,
    viewport: live?.viewport ?? viewport,
    fitted
  });
  const edit = review.edit;
  // A page kind with `edit` gets the Design tab's selection bar; any other keeps the comment card.
  if (edit) {
    return ({ fitted, viewport }) => (
      <DesignSelectBar
        key={selection.id}
        mode={mode}
        placement={placement(fitted, viewport)}
        selection={selection}
        edit={edit}
        comment={pinFormFor(review.comments, anchor, moments)}
        quickEdit={review.select.quickEdit}
        commentOpen={selection.intent === "comment"}
        onClose={review.select.done}
      />
    );
  }
  return ({ fitted, viewport }) => (
    <DesignSelectCard
      key={selection.id}
      mode={mode}
      selection={selection}
      placement={placement(fitted, viewport)}
      comment={pinFormFor(review.comments, anchor, moments)}
      askInChat={review.select.askInChat}
      onClose={review.select.done}
    />
  );
}

/** Escape closes one layer: the comment card or mode, then the versions panel. False: none was open. */
export function closeReviewLayer(review: CanvasReview | undefined): boolean {
  if (!review) return false;
  if (review.select.escape()) return true;
  if (!review.versions.open) return false;
  review.versions.close();
  return true;
}
