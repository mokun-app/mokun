/**
 * The pure parts `use-design-preview.tsx` composes the pane from: what replaces
 * the frame, the path to the board, and the small facts its hooks take.
 */

import { useCallback, type ReactNode } from "react";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { DesignPreviewPage } from "../domain/design-catalog.js";
import { DesignCanvasState } from "../features/design/DesignCanvasState.js";
import type { BoardView } from "../features/design/design-board-zoom.js";
import { designPageName, variantButtonText } from "../features/design/design-preview-menus.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { DesignBoardView } from "./use-design-board.js";
import type { DesignPagePanel } from "./use-design-page-panel.js";
import type { DesignPaneExtras } from "./use-design-preview.js";
import type { DesignPreviews } from "./use-design-previews.js";
import type { DesignSelect } from "./use-design-select.js";

/** What replaces the frame: the variant board, or the empty state while no page is there and no turn is writing one. */
export function canvasContent(
  theme: ThemeMode,
  at: {
    project: unknown;
    board: { open: boolean; content: ReactNode };
    selected: unknown;
    draft: unknown;
    working: boolean;
  }
): ReactNode {
  if (!at.project) return null;
  if (at.board.open) return at.board.content;
  return !at.selected && !at.draft && !at.working ? <DesignCanvasState mode={theme} /> : null;
}

/** The page over the board and the path to it: "‹ Design › Page" goes back to the board from a zoomed page, or into the board from the plain preview of a design with several pages. */
export function boardPaneProps(at: {
  project: ChatProjectSummary | null;
  selected: DesignPreviewPage | null;
  previews: Pick<DesignPreviews, "units">;
  board: Pick<DesignBoardView, "open" | "zoomed" | "openBoard" | "leaveZoom" | "settle">;
  boardView: readonly [BoardView, ...unknown[]];
}): Pick<DesignPaneExtras, "boardZoom" | "path"> {
  const { project, selected, board } = at;
  const boardZoom = board.open
    ? { stage: at.boardView[0].stage, from: at.boardView[0].from, onSettled: board.settle }
    : null;
  const pageCount = at.previews.units.reduce((sum, unit) => sum + unit.pages.length, 0);
  const offered = board.zoomed || (!board.open && pageCount >= 2);
  if (!project || !selected || !offered) return { boardZoom, path: null };
  return {
    boardZoom,
    path: {
      design: project.name,
      page: designPageName(selected),
      onBack: board.zoomed ? board.leaveZoom : board.openBoard
    }
  };
}

/** A request addresses the chat that owns the page, shown first when it is another one. */
export function useDesignChatRequests(
  sessionId: string | null | undefined,
  selectSession: ((id: string) => Promise<void>) | undefined
): (target: string) => Promise<void> {
  return useCallback(
    async (target: string): Promise<void> => {
      if (target && target !== sessionId) await selectSession?.(target);
    },
    [selectSession, sessionId]
  );
}

/** The panel shows the page's own style: Change, nothing picked. */
export function pageStyleShown(
  panel: DesignPagePanel,
  select: Pick<DesignSelect, "selection">
): boolean {
  return panel.shown && panel.tab === "change" && select.selection === null;
}

/** The page's name as the bar's page field reads it. */
export function pageLabelOf(
  selected: DesignPreviewPage | null,
  previews: Pick<DesignPreviews, "units" | "selectedPageId">
): string | null {
  if (!selected) return null;
  return variantButtonText(previews.units, previews.selectedPageId) ?? designPageName(selected);
}
