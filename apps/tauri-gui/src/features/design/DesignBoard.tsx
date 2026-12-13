/**
 * The design's board: its pages as `page` elements on the shared whiteboard
 * editor (`WhiteboardCanvas`), free to arrange, with titles, notes and
 * connectors. Pages are pictures; double-click one to zoom into it (the live
 * page comes over the board, which stays mounted: `design-board-zoom.ts`).
 * It covers the preview while open and takes the focus, so Escape closes it
 * from the first keypress; once the editor has the focus it hands Escape on
 * when it has nothing left to unwind. ⌘Z / ⇧⌘Z stay the editor's. While a
 * page is over it the board is `inert` (no pointer, no focus, no keys) and
 * takes the keys back, with its camera and selection as they were, on return.
 */

import { useEffect, useRef, type JSX } from "react";
import { APP_SHORTCUTS, matchesShortcut } from "../../application/app-menu-model.js";
import { Button } from "../../ui/primitives/Button.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { CANVAS_CHROME } from "../chat/ChatCanvasPane.js";
import { WhiteboardCanvas } from "../chat/whiteboard/WhiteboardCanvas.js";
import type { BoardPages, WhiteboardHostDeps } from "../chat/whiteboard/tauri-whiteboard-host.js";
import type { DesignBoardState } from "./design-board-state.js";
import { uiText } from "../../i18n/ui-text.js";

export interface DesignBoardProps {
  mode: ThemeMode;
  state: DesignBoardState;
  /** The chat whose library holds the board file. */
  sessionId: string;
  deps: WhiteboardHostDeps;
  pages: BoardPages;
  pageCount: number;
  /** Put every page kept off the board back. */
  onShowHidden: () => void;
  onRetry: () => void;
  onClose: () => void;
  /** A page is over the board: it takes neither pointer nor keys. */
  inert?: boolean | undefined;
  /** Counts the returns from a zoom; the editor takes the keys back on each. */
  returned?: number | undefined;
}

function Notice(props: {
  mode: ThemeMode;
  text: string;
  retry?: (() => void) | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      role="status"
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <span>{props.text}</span>
      {props.retry ? (
        <Button mode={props.mode} size="compact" variant="secondary" onClick={props.retry}>
          {uiText("design.board.retry")}
        </Button>
      ) : null}
    </div>
  );
}

/** "3 pages", then what is wrong with them, in plain words. */
function summary(state: DesignBoardState, pageCount: number): string[] {
  const parts: string[] = [uiText("design.board.pages", { count: pageCount })];
  if (state.status !== "ready") return parts;
  if (state.missing > 0) parts.push(uiText("design.board.missing", { count: state.missing }));
  if (state.omitted > 0) parts.push(uiText("design.board.omitted", { count: state.omitted }));
  return parts;
}

export function DesignBoard(props: DesignBoardProps): JSX.Element {
  const { mode, state } = props;
  const palette = paletteFor(mode);
  const boardRef = useRef<HTMLDivElement | null>(null);
  // Nothing else takes the focus when the board opens: keys go to it from the start.
  useEffect(() => boardRef.current?.focus({ preventScroll: true }), []);
  return (
    <div
      ref={boardRef}
      tabIndex={-1}
      inert={props.inert === true}
      role="dialog"
      aria-label={uiText("design.board.label")}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          props.onClose();
          return;
        }
        // Undo and redo are the board editor's: the page history behind the board never takes them.
        const native = event.nativeEvent;
        const historyChord =
          matchesShortcut(native, APP_SHORTCUTS.undo) ||
          matchesShortcut(native, APP_SHORTCUTS.redo) ||
          (native.ctrlKey && !native.metaKey && native.key.toLowerCase() === "y");
        if (historyChord) event.stopPropagation();
      }}
      style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
    >
      <div
        role="toolbar"
        aria-label={uiText("design.board.toolbar")}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 8px",
          minHeight: CANVAS_CHROME.headerHeight,
          boxSizing: "border-box",
          borderBottom: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`
        }}
      >
        <span style={{ ...sizeStyle("label", "semibold"), color: palette.ink }}>
          {summary(state, props.pageCount).join(" · ")}
        </span>
        <span style={{ flex: 1 }} />
        {state.status === "ready" && state.hidden > 0 ? (
          <Button mode={mode} size="compact" variant="secondary" onClick={props.onShowHidden}>
            {uiText("design.board.hidden", { count: state.hidden })}
          </Button>
        ) : null}
        <ToolbarButton
          mode={mode}
          label={uiText("design.board.close")}
          glyph="x"
          onClick={props.onClose}
        />
      </div>
      {state.status === "ready" ? (
        <WhiteboardCanvas
          key={`${props.sessionId}/${state.path}`}
          mode={mode}
          sessionId={props.sessionId}
          relativePath={state.path}
          focusSignal={props.returned}
          deps={props.deps}
          pages={props.pages}
          fallback={
            <Notice mode={mode} text={uiText("design.board.failed")} retry={props.onRetry} />
          }
        />
      ) : state.status === "failed" ? (
        <Notice mode={mode} text={uiText("design.board.failed")} retry={props.onRetry} />
      ) : (
        <Notice mode={mode} text={uiText("chat.whiteboard.opening")} />
      )}
    </div>
  );
}
