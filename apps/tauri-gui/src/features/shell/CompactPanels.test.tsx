// @vitest-environment jsdom
import type { JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { resolveShellLayout } from "../../application/derived/shell-layout.js";
import type { ShellInspectorMode } from "../../application/app-shell-store.js";
import {
  CompactPanels,
  nextInspectorMode,
  nextSidebarMode,
  useCompactPanels
} from "./CompactPanels.js";

function Harness({
  windowWidth,
  inspectorMode = "auto",
  rail,
  onMode
}: {
  windowWidth: number;
  inspectorMode?: ShellInspectorMode;
  /** The layout falls back to a rail; `shown` = it shows now. */
  rail?: { shown: boolean };
  onMode: (mode: ShellInspectorMode) => void;
}): JSX.Element {
  const layout = resolveShellLayout({ windowWidth, inspectorMode, supportsInspector: true });
  const state = useCompactPanels(layout, onMode, undefined, { rail });
  return (
    <>
      <button type="button" onClick={state.toggleSidebar}>
        toggle-sidebar
      </button>
      <button type="button" onClick={state.toggleInspector}>
        toggle-inspector
      </button>
      <button type="button" onClick={state.openRail}>
        open-rail
      </button>
      <button type="button" onClick={state.revealInspector}>
        reveal-inspector
      </button>
      <CompactPanels
        mode="light"
        state={state}
        sidebarAnchorX={86}
        railWidth={48}
        sidebar={<div>nav-content</div>}
        inspector={<div>inspector-content</div>}
        sidebarWidth={272}
        inspectorWidth={320}
      />
    </>
  );
}

describe("CompactPanels", () => {
  it("follows the Swift toggle rule: hide, force shown when that shows it, else popover", () => {
    expect(nextInspectorMode({ showsRightInspector: true }, true)).toBe("hidden");
    expect(nextInspectorMode({ showsRightInspector: false }, true)).toBe("shown");
    expect(nextInspectorMode({ showsRightInspector: false }, false)).toBeNull();
  });

  it("hides a shown rail and shows a hidden one as a rail where the column has no room", () => {
    const layout = { showsRightInspector: false };
    expect(nextInspectorMode(layout, false, { shown: true, possible: true })).toBe("hidden");
    expect(nextInspectorMode(layout, false, { shown: false, possible: true })).toBe("shown");
    expect(nextInspectorMode(layout, false, { shown: false, possible: false })).toBeNull();
  });

  it("toggles a narrow window through the mode, never a popover, once a rail is possible", () => {
    const onMode = vi.fn();
    render(<Harness windowWidth={700} rail={{ shown: false }} onMode={onMode} />);
    fireEvent.click(screen.getByText("toggle-inspector"));
    expect(onMode).toHaveBeenCalledWith("shown");
    expect(screen.queryByText("inspector-content")).toBeNull();
  });

  it("hides the rail from the toggle", () => {
    const onMode = vi.fn();
    render(<Harness windowWidth={700} rail={{ shown: true }} onMode={onMode} />);
    fireEvent.click(screen.getByText("toggle-inspector"));
    expect(onMode).toHaveBeenCalledWith("hidden");
  });

  it("opens the panel as a popover from a rail slot and closes it with the rail", () => {
    const { rerender } = render(
      <Harness windowWidth={700} rail={{ shown: true }} onMode={() => {}} />
    );
    fireEvent.click(screen.getByText("open-rail"));
    expect(screen.getByRole("dialog", { name: "Inspector" })).toBeDefined();
    expect(screen.getByText("inspector-content")).toBeDefined();
    rerender(<Harness windowWidth={700} rail={{ shown: false }} onMode={() => {}} />);
    expect(screen.queryByText("inspector-content")).toBeNull();
  });

  it("reveals the inspector as the rail's popover, and does nothing while the column shows", () => {
    const { unmount } = render(
      <Harness windowWidth={700} rail={{ shown: true }} onMode={() => {}} />
    );
    fireEvent.click(screen.getByText("reveal-inspector"));
    expect(screen.getByText("inspector-content")).toBeDefined();
    unmount();
    const onMode = vi.fn();
    render(<Harness windowWidth={1920} rail={{ shown: false }} onMode={onMode} />);
    fireEvent.click(screen.getByText("reveal-inspector"));
    expect(onMode).not.toHaveBeenCalled();
    expect(screen.queryByText("inspector-content")).toBeNull();
  });

  it("opens an auto inspector hidden for lack of content by forcing shown", () => {
    const input = {
      windowWidth: 1920,
      inspectorMode: "auto" as const,
      supportsInspector: true,
      inspectorHasContent: false
    };
    const layout = resolveShellLayout(input);
    expect(layout.showsRightInspector).toBe(false);
    const shown = resolveShellLayout({ ...input, inspectorMode: "shown" });
    expect(nextInspectorMode(layout, shown.showsRightInspector)).toBe("shown");
  });

  it("toggles the sidebar mode while the window hosts the column, else offers the popover", () => {
    const wide = { widthAllowsLeftSidebar: true, showsLeftSidebar: true };
    expect(nextSidebarMode(wide, "auto")).toBe("hidden");
    expect(nextSidebarMode({ ...wide, showsLeftSidebar: false }, "hidden")).toBe("auto");
    // Squeezed out by a companion: the popover, not a toggle with no effect.
    expect(nextSidebarMode({ ...wide, showsLeftSidebar: false }, "auto")).toBeNull();
    expect(
      nextSidebarMode({ widthAllowsLeftSidebar: false, showsLeftSidebar: false }, "auto")
    ).toBeNull();
  });

  it("flips the persisted inspector mode on wide windows without a popover", () => {
    const onMode = vi.fn();
    render(<Harness windowWidth={1920} onMode={onMode} />);
    fireEvent.click(screen.getByText("toggle-inspector"));
    expect(onMode).toHaveBeenCalledWith("hidden");
    expect(screen.queryByText("inspector-content")).toBeNull();
  });

  it("offers hidden columns as anchored popovers at narrow widths", () => {
    const onMode = vi.fn();
    render(<Harness windowWidth={700} onMode={onMode} />);
    fireEvent.click(screen.getByText("toggle-sidebar"));
    expect(screen.getByRole("dialog", { name: "Navigation sidebar" })).toBeDefined();
    expect(screen.getByText("nav-content")).toBeDefined();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("nav-content")).toBeNull();
    fireEvent.click(screen.getByText("toggle-inspector"));
    expect(onMode).not.toHaveBeenCalled();
    expect(screen.getByText("inspector-content")).toBeDefined();
  });
});

describe("CompactPanels in the Design tab", () => {
  function DesignHarness({
    shown,
    onToggle
  }: {
    shown: boolean;
    onToggle: () => void;
  }): JSX.Element {
    const layout = resolveShellLayout({
      windowWidth: 1470,
      inspectorMode: "hidden",
      supportsInspector: false
    });
    const state = useCompactPanels(layout, vi.fn(), undefined, {
      available: true,
      page: { shown, toggle: onToggle }
    });
    return (
      <>
        <button type="button" onClick={state.toggleInspector}>
          toggle-inspector
        </button>
        <button type="button" onClick={state.revealInspector}>
          reveal-inspector
        </button>
        <output aria-label="state">
          {JSON.stringify({
            shown: state.inspectorShown,
            page: state.pagePanel,
            available: state.inspectorAvailable
          })}
        </output>
      </>
    );
  }

  it("drives the page panel with the inspector toggle and never opens an inspector popover", () => {
    const onToggle = vi.fn();
    render(<DesignHarness shown={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByText("toggle-inspector"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("reveal-inspector"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("inspector-content")).toBeNull();
    expect(screen.getByLabelText("state").textContent).toBe(
      JSON.stringify({ shown: false, page: true, available: true })
    );
  });

  it("reports the panel's shown state as the toggle's", () => {
    render(<DesignHarness shown onToggle={vi.fn()} />);
    expect(screen.getByLabelText("state").textContent).toContain('"shown":true');
  });

  it("does nothing where no design is open", () => {
    function Closed(): JSX.Element {
      const layout = resolveShellLayout({
        windowWidth: 1470,
        inspectorMode: "hidden",
        supportsInspector: false
      });
      const toggle = vi.fn();
      const state = useCompactPanels(layout, vi.fn(), undefined, {
        available: false,
        page: { shown: false, toggle }
      });
      return (
        <button type="button" onClick={state.toggleInspector}>
          {state.inspectorAvailable ? "available" : "hidden"}
        </button>
      );
    }
    render(<Closed />);
    expect(screen.getByText("hidden")).toBeTruthy();
  });
});
