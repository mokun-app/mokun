/**
 * Whiteboard canvas in Tauri: mounts the shared editor core — the same code
 * the Mac webview and standalone board files run. The core renders the
 * normalized board spec (data, escaped by the renderer) inside its own shadow
 * root; no artifact HTML or artifact script executes in the main window
 * (CONTRACTS.md). A path that is not a whiteboard renders `fallback`.
 */

import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { mountWhiteboardEditor, normalizeWhiteboardSpec } from "@mokun/runtime/whiteboard-editor";
import { paletteFor, type ThemeMode, sizeStyle } from "../../../ui/theme/tokens.js";
import {
  TauriWhiteboardHost,
  WHITEBOARD_POLL_MS,
  type BoardPages,
  type WhiteboardHostDeps
} from "./tauri-whiteboard-host.js";
import { uiText } from "../../../i18n/ui-text.js";
import { boardClosing, openBoard } from "./open-boards.js";

/** What counts as the user working on the board. */
const BOARD_INPUT = ["pointerdown", "keydown", "paste", "drop"] as const;

export interface WhiteboardCanvasProps {
  mode: ThemeMode;
  sessionId: string | null;
  relativePath: string;
  deps: WhiteboardHostDeps;
  fallback: ReactNode;
  /** Reports whether the file turned out to be a board (header kind label). */
  onBoardChange?: ((isBoard: boolean) => void) | undefined;
  /** A design's board: the host that paints and opens its `page` elements. Keep it stable. */
  pages?: BoardPages | undefined;
  /** The editor takes the keyboard when this changes (a board that was covered is back). */
  focusSignal?: number | undefined;
}

type Status = "loading" | "board" | "not-board" | "error";

export function WhiteboardCanvas({
  mode,
  sessionId,
  relativePath,
  deps,
  fallback,
  onBoardChange,
  pages,
  focusSignal
}: WhiteboardCanvasProps): JSX.Element {
  const container = useRef<HTMLDivElement>(null);
  const editorRef = useRef<ReturnType<typeof mountWhiteboardEditor> | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const palette = paletteFor(mode);

  // A layout effect: its cleanup runs while the board is still on the page, so an open text field
  // is committed before the view goes.
  useLayoutEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    setStatus("loading");
    void (async () => {
      // A board of this file that was just taken down writes first: it must not be read past.
      const closing = boardClosing(relativePath);
      if (closing) await closing;
      if (disposed) return;
      const outcome = await deps.execute("loadWhiteboard", {
        path: relativePath,
        ...(sessionId ? { sessionId } : {})
      });
      if (disposed) return;
      const result =
        outcome.kind === "ok" && outcome.result && typeof outcome.result === "object"
          ? (outcome.result as {
              success?: boolean;
              spec?: unknown;
              revision?: string;
              notWhiteboard?: boolean;
            })
          : undefined;
      if (!result?.success || !result.spec) {
        setStatus(result?.notWhiteboard ? "not-board" : "error");
        return;
      }
      const node = container.current;
      if (!node) return;
      const host = new TauriWhiteboardHost(
        deps,
        { path: relativePath, sessionId },
        result.revision,
        WHITEBOARD_POLL_MS,
        pages
      );
      // Each editor has a node of its own: the one before may still be writing.
      const own = document.createElement("div");
      own.style.cssText = "position:absolute;inset:0";
      node.appendChild(own);
      const editor = mountWhiteboardEditor(own, {
        spec: normalizeWhiteboardSpec(result.spec).spec,
        revision: result.revision,
        host,
        theme: { accent: palette.accent.toLowerCase(), scheme: mode }
      });
      editorRef.current = editor;
      setStatus("board");
      const board = openBoard(relativePath, editor, host);
      for (const event of BOARD_INPUT) own.addEventListener(event, board.touch, true);
      cleanup = () => {
        editorRef.current = null;
        host.stop();
        board.close();
        own.remove();
      };
    })();
    return () => {
      disposed = true;
      cleanup?.();
    };
    // `deps` is a stable facade over the chat store; the board remounts per file / theme.
  }, [relativePath, sessionId, mode, deps, pages, palette.accent]);

  useEffect(() => {
    if (focusSignal) editorRef.current?.focus();
  }, [focusSignal]);

  useEffect(() => {
    if (status === "board" || status === "not-board") onBoardChange?.(status === "board");
  }, [status, onBoardChange]);

  if (status === "not-board") return <>{fallback}</>;
  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0, height: "100%" }}>
      <div
        ref={container}
        data-testid="whiteboard-editor"
        style={{ position: "absolute", inset: 0 }}
      />
      {status !== "board" ? (
        <p
          role="status"
          style={{
            position: "absolute",
            inset: 0,
            margin: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            ...sizeStyle("caption"),
            color: palette.inkMuted
          }}
        >
          {status === "error"
            ? uiText("chat.whiteboard.openFailed")
            : uiText("chat.whiteboard.opening")}
        </p>
      ) : null}
    </div>
  );
}
