// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { normalizeWhiteboardSpec } from "@mokun/runtime/whiteboard-editor";
import type { WhiteboardHostDeps } from "../chat/whiteboard/tauri-whiteboard-host.js";
import { DesignBoard, type DesignBoardProps } from "./DesignBoard.js";
import { createDesignBoardPages } from "./design-board-pages.js";

const HOME = "chat-1/artifacts/shop/home.html";
const spec = normalizeWhiteboardSpec({
  elements: [
    { id: "home", kind: "page", page: HOME, title: "Home", x: 0, y: 0 },
    {
      id: "gone",
      kind: "page",
      page: "chat-1/artifacts/shop/old.html",
      missing: true,
      x: 0,
      y: 400
    }
  ]
}).spec;

function deps(): WhiteboardHostDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    execute: vi.fn(async (method: string): Promise<ExecuteOutcome> => {
      calls.push(method);
      return method === "getDesignPageThumbnail"
        ? { kind: "ok", id: "1", result: { success: true, jpegBase64: "QUJD" } }
        : { kind: "ok", id: "1", result: { success: true, spec, revision: "r1" } };
    }),
    sendMessage: vi.fn(async () => ({ ok: true, queued: false })),
    reveal: vi.fn(async () => undefined),
    openExternal: vi.fn(async () => undefined)
  };
}

function board(over: Partial<DesignBoardProps> = {}) {
  const runtime = deps();
  const pages = createDesignBoardPages({
    execute: runtime.execute,
    versionOf: () => 1,
    onFocus: vi.fn(),
    onHide: vi.fn()
  });
  const props: DesignBoardProps = {
    mode: "light",
    state: {
      status: "ready",
      path: "library/.design-board/board.html",
      missing: 1,
      omitted: 0,
      hidden: 0,
      flows: { tiles: [], arrows: [] }
    },
    sessionId: "chat-1",
    deps: runtime,
    pages,
    pageCount: 3,
    onShowHidden: vi.fn(),
    onRetry: vi.fn(),
    onClose: vi.fn(),
    ...over
  };
  render(<DesignBoard {...props} />);
  return { props, runtime };
}

describe("DesignBoard", () => {
  it("takes the focus when it opens, so Escape closes it from the first keypress", () => {
    const { props } = board({ state: { status: "loading" } });
    const dialog = screen.getByRole("dialog", { name: "All variants" });
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("keeps undo and redo off the page history behind the board", () => {
    const { props } = board({ state: { status: "loading" } });
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    const dialog = screen.getByRole("dialog", { name: "All variants" });
    fireEvent.keyDown(dialog, { key: "z", code: "KeyZ", metaKey: true });
    fireEvent.keyDown(dialog, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true });
    fireEvent.keyDown(dialog, { key: "y", code: "KeyY", ctrlKey: true });
    expect(seen).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: "ArrowRight", code: "ArrowRight" });
    expect(seen, "other keys still travel on").toHaveBeenCalledOnce();
    window.removeEventListener("keydown", seen);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("says plainly how many pages there are and how many no longer exist", () => {
    board({
      state: {
        status: "ready",
        path: "library/.design-board/board.html",
        missing: 2,
        omitted: 4,
        hidden: 0,
        flows: { tiles: [], arrows: [] }
      }
    });
    expect(screen.getByRole("toolbar").textContent).toContain(
      "3 pages · 2 pages no longer exist · 4 more pages not shown"
    );
  });

  it("mounts the shared editor on the board file and paints the page pictures through the host", async () => {
    const { runtime } = board();
    expect(runtime.execute).toHaveBeenCalledWith("loadWhiteboard", {
      path: "library/.design-board/board.html",
      sessionId: "chat-1"
    });
    await waitFor(() => expect(runtime.calls).toContain("getDesignPageThumbnail"));
    expect(runtime.execute).toHaveBeenCalledWith("getDesignPageThumbnail", {
      sessionId: "chat-1",
      path: "artifacts/shop/home.html"
    });
    // A page that no longer exists is a marker: it is never rendered.
    expect(runtime.calls.filter((call) => call === "getDesignPageThumbnail")).toHaveLength(1);
    const shadow = screen.getByTestId("whiteboard-editor").firstElementChild!.shadowRoot!;
    await waitFor(() => {
      const tile = shadow.querySelector<HTMLElement>('[data-mokun-id="home"]');
      expect(tile?.style.getPropertyValue("--page-pic")).toContain("data:image/jpeg;base64,QUJD");
    });
  });

  it("offers Hide from board on a page tile's context menu and hands the page to the host", async () => {
    const onHide = vi.fn();
    const runtime = deps();
    const pages = createDesignBoardPages({
      execute: runtime.execute,
      versionOf: () => 1,
      onFocus: vi.fn(),
      onHide
    });
    board({ pages, deps: runtime });
    const shadowOf = () => screen.getByTestId("whiteboard-editor").firstElementChild?.shadowRoot;
    await waitFor(() => expect(shadowOf()?.querySelector('[data-mokun-id="home"]')).toBeTruthy());
    const shadow = shadowOf()!;
    const viewport = shadow.querySelector<HTMLElement>(".wb-viewport");
    expect(viewport).toBeTruthy();
    // Select all, then open the menu on the selection (jsdom has no layout to aim a click with).
    fireEvent.keyDown(viewport!, { key: "a", metaKey: true, ctrlKey: true });
    fireEvent.contextMenu(viewport!, { clientX: 20, clientY: 20 });
    const item = await waitFor(() => {
      const found = [...shadow.querySelectorAll<HTMLElement>("*")].find(
        (node) => node.children.length === 0 && node.textContent?.trim() === "Hide from board"
      );
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(item.closest("button, [role=menuitem]") ?? item);
    expect(onHide).toHaveBeenCalledWith(HOME);
  });

  it("offers Show hidden pages only while pages are kept off the board", () => {
    board();
    expect(screen.queryByRole("button", { name: /hidden/ })).toBeNull();
  });

  it("shows the hidden pages again from the toolbar", () => {
    const { props } = board({
      state: {
        status: "ready",
        path: "library/.design-board/board.html",
        missing: 0,
        omitted: 0,
        hidden: 2,
        flows: { tiles: [], arrows: [] }
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Show 2 hidden pages" }));
    expect(props.onShowHidden).toHaveBeenCalledOnce();
  });

  it("offers Try again when the board could not be opened", () => {
    const { props } = board({ state: { status: "failed" } });
    expect(screen.getByRole("status").textContent).toContain("The board could not be opened.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.onRetry).toHaveBeenCalledOnce();
  });
});
