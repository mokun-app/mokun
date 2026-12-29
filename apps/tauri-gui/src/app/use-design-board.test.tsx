// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { normalizeWhiteboardSpec } from "@mokun/runtime/whiteboard-editor";
import type { DesignPreviewUnit } from "../domain/design-catalog.js";
import type { DesignBoardState } from "../features/design/design-board-state.js";
import {
  nextBoardState,
  useBoardView,
  useDesignBoard,
  type DesignBoardView
} from "./use-design-board.js";

const page = (name: string, modifiedAt: number) => ({
  sessionId: "chat-1",
  ref: `artifacts/shop/${name}.html`,
  absolutePath: `/x/${name}.html`,
  modifiedAt
});
const units = (modifiedAt: number): DesignPreviewUnit[] => [
  {
    sessionId: "chat-1",
    unit: "artifacts/shop",
    modifiedAt,
    pages: [page("home", modifiedAt), page("cart", 1)]
  }
];
const board = normalizeWhiteboardSpec({
  elements: [{ id: "home", kind: "page", page: "chat-1/artifacts/shop/home.html", x: 0, y: 0 }]
}).spec;

function store(answer: () => ExecuteOutcome = () => boardAnswer()) {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  return {
    calls,
    executeRaw: vi.fn(async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      if (method === "getDesignBoard") return answer();
      if (method === "getDesignPageThumbnail") {
        return { kind: "ok", id: "1", result: { success: true, jpegBase64: "QUJD" } };
      }
      return { kind: "ok", id: "1", result: { success: true, spec: board, revision: "r1" } };
    })
  };
}
const boardAnswer = (): ExecuteOutcome => ({
  kind: "ok",
  id: "1",
  result: { success: true, path: "library/.design-board/board.html", missing: [] }
});

interface Props {
  filesRevision: number;
  units: DesignPreviewUnit[];
  projectId: string;
  opening?: { view: "deck" | "page" | "film" | "board" | null; onTaken: () => void };
}

/** The hook with its board drawn, as the Design preview draws it. */
function mount(fake: ReturnType<typeof store>) {
  const onFocusPage = vi.fn();
  const onFlows = vi.fn();
  const api: { current: DesignBoardView | null } = { current: null };
  function Probe(props: Props) {
    const [view, dispatch] = useBoardView();
    const board = useDesignBoard({
      chatStore: fake as never,
      theme: "light",
      sessionId: "chat-1",
      ready: true,
      projectName: "Shop",
      onFocusPage,
      view,
      dispatch,
      opening: { view: null, onTaken: vi.fn() },
      onFlows,
      ...props
    });
    api.current = board;
    return <>{board.content}</>;
  }
  const view = render(<Probe filesRevision={0} units={units(1)} projectId="p1" />);
  return {
    api,
    onFocusPage,
    onFlows,
    update: (props: Props) => view.rerender(<Probe {...props} />)
  };
}

const asked = (fake: ReturnType<typeof store>, method: string) =>
  fake.calls.filter((call) => call.method === method);

describe("useDesignBoard", () => {
  it("hands the board's arrows on each time it reads the board", async () => {
    const flows = { tiles: ["chat-1/artifacts/shop/home.html"], arrows: [] };
    const fake = store(() => ({
      kind: "ok",
      id: "1",
      result: { success: true, path: "library/.design-board/board.html", missing: [], flows }
    }));
    const view = mount(fake);
    act(() => view.api.current?.openBoard());
    await waitFor(() => expect(view.onFlows).toHaveBeenCalledWith(flows));
  });

  it("asks for the board only once opened, with the chat and the design's name", async () => {
    const fake = store();
    const view = mount(fake);
    expect(fake.calls).toEqual([]);
    expect(view.api.current?.content).toBeNull();
    act(() => view.api.current?.openBoard());
    await waitFor(() =>
      expect(fake.executeRaw).toHaveBeenCalledWith("loadWhiteboard", {
        path: "library/.design-board/board.html",
        sessionId: "chat-1"
      })
    );
    expect(fake.calls[0]).toEqual({
      method: "getDesignBoard",
      params: { sessionId: "chat-1", title: "Shop" }
    });
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps the board on screen when it is asked for while already open", async () => {
    const view = mount(store());
    act(() => view.api.current?.openBoard());
    await waitFor(() => expect(view.onFlows).toHaveBeenCalled());
    const drawn = screen.getByRole("dialog").innerHTML;
    act(() => view.api.current?.openBoard());
    expect(screen.getByRole("dialog").innerHTML).toBe(drawn);
  });

  it("asks again when the design's files change, and closes when the project switches", async () => {
    const fake = store();
    const view = mount(fake);
    act(() => view.api.current?.openBoard());
    await waitFor(() => expect(asked(fake, "getDesignBoard")).toHaveLength(1));
    view.update({ filesRevision: 1, units: units(1), projectId: "p1" });
    await waitFor(() => expect(asked(fake, "getDesignBoard")).toHaveLength(2));
    view.update({ filesRevision: 1, units: units(1), projectId: "p2" });
    await waitFor(() => expect(view.api.current?.open).toBe(false));
  });

  it("zooms into a page from its tile, keeps the board mounted, and zooms back out", async () => {
    const fake = store();
    const view = mount(fake);
    act(() => view.api.current?.openBoard());
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    const home = "chat-1/artifacts/shop/home.html";
    const tile = { x: 10, y: 20, width: 300, height: 200 };
    act(() => {
      // What the board editor's host hook calls when a tile is double-clicked.
      view.api.current?.focusPage(home, "phone", tile);
    });
    expect(view.onFocusPage).toHaveBeenCalledWith(home, "phone");
    expect(view.api.current?.view).toEqual({ open: true, stage: "in", from: tile });
    expect(view.api.current?.zoomed).toBe(true);
    // The board is still the same dialog: nothing reloaded.
    expect(screen.getByRole("dialog").hasAttribute("inert")).toBe(true);
    act(() => view.api.current?.settle());
    expect(view.api.current?.view.stage).toBe("zoomed");
    act(() => view.api.current?.leaveZoom());
    expect(view.api.current?.view.stage).toBe("leaving");
    act(() => view.api.current?.settle());
    expect(view.api.current?.view).toEqual({ open: true, stage: "out", from: null });
    expect(screen.getByRole("dialog").hasAttribute("inert")).toBe(false);
    expect(asked(fake, "getDesignBoard")).toHaveLength(1);
  });

  it("opens the board only when the design's content asks for it, and takes the ask once", () => {
    const view = mount(store());
    const onTaken = vi.fn();
    const props = { filesRevision: 0, units: units(1), projectId: "p1" };
    view.update({ ...props, opening: { view: "page", onTaken } });
    expect(view.api.current?.open).toBe(false);
    expect(onTaken).toHaveBeenCalledTimes(1);
    view.update({ ...props, opening: { view: "board", onTaken } });
    expect(view.api.current?.open).toBe(true);
    expect(onTaken).toHaveBeenCalledTimes(2);
  });

  it("keeps the board on screen when a reload fails", () => {
    const ready: DesignBoardState = {
      status: "ready",
      path: "b.html",
      missing: 0,
      omitted: 0,
      hidden: 0,
      flows: { tiles: [], arrows: [] }
    };
    expect(nextBoardState(ready, { status: "failed" })).toBe(ready);
    expect(nextBoardState({ status: "loading" }, { status: "failed" })).toEqual({
      status: "failed"
    });
    expect(nextBoardState(ready, { ...ready, missing: 1 })).toEqual({ ...ready, missing: 1 });
  });

  it("hides a page from its tile's menu and shows hidden pages again, each asking the board anew", async () => {
    const fake = store(() => ({
      kind: "ok",
      id: "1",
      result: {
        success: true,
        path: "library/.design-board/board.html",
        missing: [],
        hidden: ["chat-1/artifacts/shop/draft.html"]
      }
    }));
    const view = mount(fake);
    act(() => view.api.current?.openBoard());
    await waitFor(() => expect(asked(fake, "getDesignBoard")).toHaveLength(1));

    const shadowOf = () => screen.getByTestId("whiteboard-editor").firstElementChild?.shadowRoot;
    await waitFor(() => expect(shadowOf()?.querySelector('[data-mokun-id="home"]')).toBeTruthy());
    const viewport = shadowOf()!.querySelector<HTMLElement>(".wb-viewport")!;
    fireEvent.keyDown(viewport, { key: "a", metaKey: true, ctrlKey: true });
    fireEvent.contextMenu(viewport, { clientX: 20, clientY: 20 });
    const item = await waitFor(() => {
      const found = [...shadowOf()!.querySelectorAll<HTMLElement>("*")].find(
        (node) => node.children.length === 0 && node.textContent?.trim() === "Hide from board"
      );
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(item.closest("button, [role=menuitem]") ?? item);
    await waitFor(() => expect(asked(fake, "getDesignBoard")).toHaveLength(2));
    expect(asked(fake, "setDesignPageBoardHidden")).toEqual([
      {
        method: "setDesignPageBoardHidden",
        params: { sessionId: "chat-1", path: "artifacts/shop/home.html", hidden: true }
      }
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Show 1 hidden page" }));
    await waitFor(() => expect(asked(fake, "getDesignBoard")).toHaveLength(3));
    expect(asked(fake, "showHiddenDesignPages")[0]?.params).toEqual({ sessionId: "chat-1" });
  });

  it("renders a page's picture once per file version", async () => {
    const fake = store();
    const view = mount(fake);
    act(() => view.api.current?.openBoard());
    await waitFor(() => expect(asked(fake, "getDesignPageThumbnail")).toHaveLength(1));
    // The same version again: the picture comes from the cache.
    view.update({ filesRevision: 1, units: units(1), projectId: "p1" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(asked(fake, "getDesignPageThumbnail")).toHaveLength(1);
    // Rewritten: asked again.
    view.update({ filesRevision: 2, units: units(5), projectId: "p1" });
    await waitFor(() => expect(asked(fake, "getDesignPageThumbnail")).toHaveLength(2));
  });
});
