/**
 * The open design's board (out of `use-design-preview.tsx`): on open it asks
 * the runtime for the design's board file (`getDesignBoard` — created from the
 * pages on first use, reconciled after: new pages placed, gone pages marked)
 * and mounts the shared whiteboard editor on it. The board is asked again
 * whenever the design's files change, and its pictures when a page's file
 * version does. Double-click on a page zooms into it: the preview's live page
 * comes over the board, which stays mounted underneath (`design-board-zoom.ts`;
 * board tiles stay pictures). The board does not follow a project switch.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode
} from "react";
import type { ChatStore } from "../application/chat-store.js";
import { designPageId, type DesignPreviewUnit } from "../domain/design-catalog.js";
import { DesignBoard } from "../features/design/DesignBoard.js";
import {
  BOARD_CLOSED,
  boardInert,
  boardViewReducer,
  type BoardView,
  type BoardViewAction,
  type TileRect
} from "../features/design/design-board-zoom.js";
import { readDesignBoard, type DesignBoardState } from "../features/design/design-board-state.js";
import { createDesignBoardPages, splitBoardPage } from "../features/design/design-board-pages.js";
import type { BoardFlows } from "../domain/design-flow-order.js";
import type { DesignOpenView } from "../domain/design-open-view.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useWhiteboardDeps } from "./use-whiteboard-deps.js";

/** The board's open / zoomed state; made before the frame, which the zoomed page needs. */
export function useBoardView(): [BoardView, Dispatch<BoardViewAction>] {
  return useReducer(boardViewReducer, BOARD_CLOSED);
}

export interface DesignBoardView {
  open: boolean;
  /** A page is on screen over the board (growing out of its tile, shown, or falling back). */
  zoomed: boolean;
  view: BoardView;
  openBoard: () => void;
  close: () => void;
  /** A tile was double-clicked: the page grows out of `rect` (what the board editor's host hook calls). */
  focusPage: (page: string, device: string | undefined, rect: TileRect) => void;
  /** The page falls back into its tile. */
  leaveZoom: () => void;
  /** The zoom's animation ended. */
  settle: () => void;
  /** The board, while it is open and the design has a chat to keep it in. */
  content: ReactNode;
}

/** A reload that fails keeps the board that is on screen. */
export function nextBoardState(prev: DesignBoardState, next: DesignBoardState): DesignBoardState {
  return next.status === "failed" && prev.status === "ready" ? prev : next;
}

/** Changes whenever a page of the design is written. */
const pageVersions = (units: readonly DesignPreviewUnit[]): string =>
  units
    .flatMap((unit) => unit.pages.map((page) => `${designPageId(page)}@${page.modifiedAt}`))
    .join("|");

export function useDesignBoard(input: {
  chatStore: ChatStore;
  theme: ThemeMode;
  /** The design's chat (its library holds the board); null before one is open. */
  sessionId: string | null;
  ready: boolean;
  projectId: string | null;
  projectName: string;
  units: readonly DesignPreviewUnit[];
  /** The design's files revision: the board is asked again when it moves. */
  filesRevision: number;
  /** The user went into a page element: show it (and the device the tile was drawn for). */
  onFocusPage: (pageId: string, device: string | undefined) => void;
  view: BoardView;
  dispatch: Dispatch<BoardViewAction>;
  /** What the design's content asks to open in: the board comes up for "board" (`designOpenView`). */
  opening: { view: DesignOpenView | null; onTaken: () => void };
  /** The board's arrows, each time the board is read (a presentation follows them). */
  onFlows: (flows: BoardFlows) => void;
}): DesignBoardView {
  const { chatStore, sessionId, ready, projectId, projectName, filesRevision } = input;
  const { view, dispatch } = input;
  const { open } = view;
  // Counts the returns from a zoom: the board editor takes the keys back each time.
  const [returned, setReturned] = useState(0);
  const [state, setState] = useState<DesignBoardState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const deps = useWhiteboardDeps(chatStore);
  const latest = useRef(input);
  latest.current = input;

  const pages = useMemo(
    () =>
      createDesignBoardPages({
        execute: deps.execute,
        versionOf: (page) =>
          latest.current.units
            .flatMap((unit) => unit.pages)
            .find((entry) => designPageId(entry) === page)?.modifiedAt,
        onFocus: (page, device, from) => {
          latest.current.onFocusPage(page, device);
          latest.current.dispatch({ type: "focus", from });
        },
        onHide: (page) => {
          const target = splitBoardPage(page);
          if (!target) return;
          void chatStore
            .executeRaw("setDesignPageBoardHidden", { ...target, hidden: true })
            .then(() => setAttempt((count) => count + 1));
        }
      }),
    [deps, chatStore]
  );

  useEffect(() => dispatch({ type: "close" }), [projectId, dispatch]);

  useEffect(() => {
    if (!open || !ready || !sessionId) return;
    let cancelled = false;
    void chatStore
      .executeRaw("getDesignBoard", { sessionId, title: projectName })
      .then((outcome) => {
        if (cancelled) return;
        const next = readDesignBoard(outcome);
        if (next.status === "ready") latest.current.onFlows(next.flows);
        setState((prev) => nextBoardState(prev, next));
      });
    return () => {
      cancelled = true;
    };
  }, [chatStore, open, ready, sessionId, projectName, filesRevision, attempt]);

  // A page written since: the pictures are fetched again (an unchanged page answers from its cache).
  const versions = pageVersions(input.units);
  useEffect(() => pages.changed(), [pages, versions]);

  const openBoard = useCallback(() => {
    // An open board is loaded already; nothing would load it again.
    if (!latest.current.view.open) setState({ status: "loading" });
    dispatch({ type: "open" });
  }, [dispatch]);
  const { view: openingView, onTaken: openingTaken } = input.opening;
  useEffect(() => {
    if (openingView === null) return;
    if (openingView === "board") openBoard();
    openingTaken();
  }, [openingView, openBoard, openingTaken]);
  const close = useCallback(() => dispatch({ type: "close" }), [dispatch]);
  const leaveZoom = useCallback(() => dispatch({ type: "leave" }), [dispatch]);
  const settle = useCallback(() => {
    if (latest.current.view.stage === "leaving") setReturned((count) => count + 1);
    dispatch({ type: "settled" });
  }, [dispatch]);
  const showHidden = useCallback(() => {
    if (!sessionId) return;
    void chatStore
      .executeRaw("showHiddenDesignPages", { sessionId })
      .then(() => setAttempt((count) => count + 1));
  }, [chatStore, sessionId]);
  const retry = useCallback((): void => {
    setState({ status: "loading" });
    setAttempt((count) => count + 1);
  }, []);

  return {
    open,
    zoomed: view.open && view.stage !== "out",
    view,
    openBoard,
    close,
    focusPage: pages.focus,
    leaveZoom,
    settle,
    content:
      open && sessionId ? (
        <DesignBoard
          mode={input.theme}
          state={state}
          sessionId={sessionId}
          deps={deps}
          pages={pages}
          pageCount={input.units.reduce((sum, unit) => sum + unit.pages.length, 0)}
          onShowHidden={showHidden}
          onRetry={retry}
          onClose={close}
          inert={boardInert(view)}
          returned={returned}
        />
      ) : null
  };
}
