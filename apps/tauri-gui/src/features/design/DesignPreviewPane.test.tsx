// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { BOARD_REVEAL_WAIT_MS } from "./design-board-zoom.js";
import { DesignPreviewPane } from "./DesignPreviewPane.js";

const base = {
  mode: "light" as const,
  bar: <div role="toolbar" aria-label="Design preview bar" />,
  previewContent: null,
  error: null,
  expanded: false,
  onToggleExpanded: vi.fn()
};

const frame = {
  src: `mokun-design://localhost/${"d".repeat(32)}/artifacts/a/index.html?r=0`,
  title: "Landing",
  device: "fit" as const,
  zoom: "fit" as const,
  picking: false,
  onAgentMessage: vi.fn(),
  onPoster: vi.fn()
};

const TILE = { x: 1, y: 2, width: 3, height: 4 };

describe("DesignPreviewPane", () => {
  afterEach(() => vi.useRealTimers());

  it("shows one bar above the page's native frame, never the browser pane", () => {
    const view = render(<DesignPreviewPane {...base} frame={frame} />);
    expect(screen.getByRole("toolbar", { name: "Design preview bar" })).toBeTruthy();
    expect(view.container.querySelector("iframe")?.getAttribute("title")).toBe("Landing");
    expect(screen.queryByRole("application")).toBeNull();
  });

  it("shows the board or empty state instead of the frame, and why a page cannot be shown", () => {
    const board = render(
      <DesignPreviewPane {...base} frame={null} previewContent={<p>Variant board</p>} />
    );
    expect(board.getByText("Variant board")).toBeTruthy();
    expect(board.container.querySelector("iframe")).toBeNull();
    board.unmount();
    render(<DesignPreviewPane {...base} frame={{ ...frame, src: null }} error="no connection" />);
    expect(screen.getByText("The page cannot be shown")).toBeTruthy();
    expect(screen.getByText("no connection")).toBeTruthy();
  });

  it("keeps the frame mounted but unseen under the open board", () => {
    const view = render(
      <DesignPreviewPane
        {...base}
        frame={frame}
        previewContent={<p>Variant board</p>}
        boardZoom={{ stage: "out", from: null, onSettled: vi.fn() }}
      />
    );
    expect(view.getByText("Variant board")).toBeTruthy();
    expect(view.container.querySelector("iframe")?.getAttribute("title")).toBe("Landing");
    const layer = view.container.querySelector("[data-board-zoom-layer='out']");
    expect(layer?.getAttribute("data-board-zoom-pose")).toBe("hidden");
    expect(layer?.hasAttribute("inert")).toBe(true);
  });

  it("holds a zoom until the page has painted, then grows it; a page that never paints grows after the wait", () => {
    vi.useFakeTimers();
    const onSettled = vi.fn();
    const view = render(
      <DesignPreviewPane
        {...base}
        frame={frame}
        previewContent={<p>Variant board</p>}
        boardZoom={{ stage: "in", from: TILE, onSettled }}
      />
    );
    const layer = view.container.querySelector("[data-board-zoom-layer='in']");
    expect(layer?.getAttribute("data-board-zoom-pose")).toBe("waiting");
    expect(onSettled).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(BOARD_REVEAL_WAIT_MS);
    });
    expect(layer?.getAttribute("data-board-zoom-pose")).toBe("grow");
    // jsdom has no Web Animations: the zoom ends at once, as with nothing to animate.
    expect(onSettled).toHaveBeenCalled();
  });

  it("grows at once when there is no frame to wait for, so the failure shows", () => {
    const onSettled = vi.fn();
    render(
      <DesignPreviewPane
        {...base}
        frame={{ ...frame, src: null }}
        error="no connection"
        previewContent={<p>Variant board</p>}
        boardZoom={{ stage: "in", from: TILE, onSettled }}
      />
    );
    expect(onSettled).toHaveBeenCalled();
    expect(screen.getByText("no connection")).toBeTruthy();
  });

  it("shows the path of the shown page and goes back to the board from its design name", () => {
    const onBack = vi.fn();
    render(
      <DesignPreviewPane
        {...base}
        frame={frame}
        path={{ design: "Shop", page: "Pricing", onBack }}
      />
    );
    const path = screen.getByRole("navigation", { name: "Where you are" });
    expect(path.textContent).toContain("Pricing");
    fireEvent.click(screen.getByRole("button", { name: /Shop/ }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("zooms with the page chords typed on the pane's chrome", () => {
    const onZoomKey = vi.fn();
    render(
      <DesignPreviewPane
        {...base}
        frame={frame}
        onZoomKey={onZoomKey}
        bar={<button type="button">Bar button</button>}
      />
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Bar button" }), {
      key: "-",
      metaKey: true
    });
    expect(onZoomKey).toHaveBeenCalledWith("out");
  });

  it("offers Reload where a page cannot be shown or never answered", () => {
    const onReload = vi.fn();
    const stuck = render(
      <DesignPreviewPane
        {...base}
        frame={frame}
        error="The page did not respond. Reload to try again."
        onReload={onReload}
      />
    );
    fireEvent.click(stuck.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledOnce();
    stuck.unmount();
    const failed = render(
      <DesignPreviewPane
        {...base}
        frame={{ ...frame, src: null }}
        error="no connection"
        onReload={onReload}
      />
    );
    fireEvent.click(failed.getByRole("button", { name: "Reload" }));
    expect(onReload).toHaveBeenCalledTimes(2);
  });

  it("closes the innermost layer on Escape, then leaves the expanded state — it has no close", () => {
    const onToggleExpanded = vi.fn();
    const layers = [true];
    const view = render(
      <DesignPreviewPane
        {...base}
        frame={frame}
        onToggleExpanded={onToggleExpanded}
        onEscape={() => layers.shift() ?? false}
      />
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onToggleExpanded).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onToggleExpanded, "not expanded: nothing to leave").not.toHaveBeenCalled();
    view.rerender(
      <DesignPreviewPane {...base} frame={frame} expanded onToggleExpanded={onToggleExpanded} />
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onToggleExpanded).toHaveBeenCalledOnce();
  });

  it("puts a side panel beside the frame without loading the page again", () => {
    const view = render(<DesignPreviewPane {...base} frame={frame} />);
    const iframe = view.container.querySelector("iframe");
    view.rerender(
      <DesignPreviewPane {...base} frame={frame} side={<aside aria-label="Presenter view" />} />
    );
    expect(screen.getByRole("complementary", { name: "Presenter view" })).toBeTruthy();
    expect(view.container.querySelector("iframe")).toBe(iframe);
    view.rerender(<DesignPreviewPane {...base} frame={frame} />);
    expect(view.container.querySelector("iframe")).toBe(iframe);
  });

  it("shows a motion page's transport below the frame without reloading the page, and none otherwise", () => {
    const onGo = vi.fn();
    const motion = {
      state: { duration: 8, scenes: [], time: 1, playing: false },
      onGo
    };
    const view = render(<DesignPreviewPane {...base} frame={frame} />);
    expect(screen.queryByRole("group", { name: "Animation timeline" })).toBeNull();
    const iframe = view.container.querySelector("iframe");
    view.rerender(<DesignPreviewPane {...base} frame={frame} motion={motion} />);
    expect(screen.getByRole("group", { name: "Animation timeline" })).toBeTruthy();
    expect(view.container.querySelector("iframe")).toBe(iframe);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(onGo).toHaveBeenCalledWith({ command: "play" });
    view.rerender(<DesignPreviewPane {...base} frame={frame} motion={null} />);
    expect(screen.queryByRole("group", { name: "Animation timeline" })).toBeNull();
  });

  it("docks the page panel beside the frame without reloading the page, and leaves it out while it is not shown", () => {
    const dock = {
      shown: true,
      tabs: { value: "change" as const, openComments: 0, onChange: vi.fn() },
      onRowWidth: vi.fn(),
      storedWidth: null,
      onWidth: vi.fn(),
      content: <p>Panel content</p>
    };
    const view = render(<DesignPreviewPane {...base} frame={frame} panel={dock} />);
    expect(screen.getByRole("complementary", { name: "Page panel" })).toBeTruthy();
    expect(screen.getByText("Panel content")).toBeTruthy();
    const iframe = view.container.querySelector("iframe");
    view.rerender(<DesignPreviewPane {...base} frame={frame} panel={{ ...dock, shown: false }} />);
    expect(screen.queryByRole("complementary", { name: "Page panel" })).toBeNull();
    expect(screen.queryByText("Panel content")).toBeNull();
    expect(view.container.querySelector("iframe")).toBe(iframe);
  });

  it("tells the panel's owner how wide the preview row is", () => {
    const dock = {
      shown: false,
      tabs: { value: "change" as const, openComments: 0, onChange: vi.fn() },
      storedWidth: null,
      onWidth: vi.fn(),
      onRowWidth: vi.fn(),
      content: null
    };
    render(<DesignPreviewPane {...base} frame={frame} panel={dock} />);
    expect(dock.onRowWidth).toHaveBeenCalled();
  });

  it("keeps the panel beside the variant board and the empty state too", () => {
    const dock = {
      shown: true,
      tabs: { value: "change" as const, openComments: 0, onChange: vi.fn() },
      onRowWidth: vi.fn(),
      storedWidth: 360,
      onWidth: vi.fn(),
      content: <p>Panel content</p>
    };
    render(
      <DesignPreviewPane
        {...base}
        frame={null}
        previewContent={<p>Variant board</p>}
        panel={dock}
      />
    );
    expect(screen.getByText("Variant board")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Page panel" })).toBeTruthy();
  });
});
