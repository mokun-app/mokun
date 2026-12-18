// @vitest-environment jsdom
import { cloneElement, type JSX } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { resolveShellLayout } from "../../application/derived/shell-layout.js";
import { MainShell, shellCardStyle } from "./MainShell.js";
import { Sidebar } from "./Sidebar.js";
import { WindowTitleBar } from "./WindowTitleBar.js";
import { elevation, paletteFor } from "../../ui/theme/tokens.js";
import { ELEVATION_LAYERS } from "../../ui/theme/palette.generated.js";
import { WINDOW_AXIS_OFFSET_VAR } from "../../ui/primitives/window-axis.js";

function shell(windowWidth: number): JSX.Element {
  const layout = resolveShellLayout({
    windowWidth,
    inspectorMode: "auto",
    supportsInspector: true
  });
  return (
    <MainShell
      mode="light"
      layout={layout}
      sidebar={
        <Sidebar
          mode="light"
          workspaceName="demo"
          activeModal={null}
          sessions={[{ id: "a", title: "Alpha", updatedAt: 1 }]}
          selectedSessionId="a"
          onSelectSession={() => {}}
          onRenameSession={() => {}}
          onDeleteSession={() => {}}
          onCreateSession={() => {}}
          onOpenSettings={() => {}}
          onOpenCustomize={() => {}}
        />
      }
      titleBar={<WindowTitleBar mode="light" />}
      main={<div>detail</div>}
      inspector={<div>inspector</div>}
    />
  );
}

describe("MainShell", () => {
  it("stamps the effective theme on <html> so body portals resolve tokens", () => {
    render(shell(1400));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("lays a translucent ground over the window backdrop and clears the page under it", () => {
    const view = render(cloneElement(shell(1400), { translucentGround: true }));
    const root = view.container.firstElementChild as HTMLElement;
    expect(document.documentElement.dataset.ground).toBe("glass");
    expect(root.style.backgroundColor).toMatch(/^rgba\(.*, 0\)$/);
    view.unmount();
    expect(document.documentElement.dataset.ground).toBeUndefined();
  });

  it("keeps the opaque ground without a window backdrop", () => {
    const { container } = render(shell(1400));
    expect(document.documentElement.dataset.ground).toBeUndefined();
    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toMatch(/^rgb\(/);
  });

  it("shows all three columns at wide widths", () => {
    const { container } = render(shell(1400));
    expect(screen.getByLabelText("Sessions")).toBeDefined();
    expect(screen.getByLabelText("Main detail")).toBeDefined();
    expect(screen.getByLabelText("Inspector")).toBeDefined();
    expect(container.firstElementChild?.getAttribute("data-theme")).toBe("light");
  });

  it("keeps the inspector flat on the ground, inset from the window edges", () => {
    const { container } = render(shell(1400));
    const aside = screen.getByLabelText("Inspector");
    // Both cards start below the shared titlebar band (56 px).
    expect(aside.style.padding).toBe("56px 8px 8px 0px");
    expect(aside.style.borderLeft).toBe("");
    const card = container.querySelector<HTMLElement>("[data-inspector-card]");
    expect(card?.style.background).toBe("");
    expect(card?.style.boxShadow).toBe("");
    expect(card?.textContent).toBe("inspector");
  });

  it("starts the sidebar and inspector cards at the same y, below the titlebar band", () => {
    const { container } = render(shell(1400));
    const sidebarColumn = container.querySelector<HTMLElement>("[data-sidebar-card]")!
      .parentElement as HTMLElement;
    expect(sidebarColumn.style.padding).toBe("56px 0px 8px 8px");
    expect(screen.getByLabelText("Inspector").style.paddingTop).toBe("56px");
    // Nothing sits above the inspector header inside its card.
    expect(container.querySelector<HTMLElement>("[data-inspector-card]")?.style.paddingTop).toBe(
      ""
    );
  });

  it("hands centered content the window axis and publishes the column widths on the root", () => {
    const { unmount } = render(shell(1400));
    const wide = screen.getByLabelText("Main detail");
    const root = wide.closest<HTMLElement>("[data-theme]")!;
    // Derived from the two column variables so a drag moves it without React.
    expect(wide.parentElement!.style.getPropertyValue(WINDOW_AXIS_OFFSET_VAR)).toBe(
      "calc((var(--cx-inspector-w) - var(--cx-sidebar-w)) / 2)"
    );
    expect(root.style.getPropertyValue("--cx-sidebar-w")).toBe("272px");
    expect(root.style.getPropertyValue("--cx-inspector-w")).toBe("320px");
    unmount();
    render(shell(700));
    const narrowRoot = screen.getByLabelText("Main detail").closest<HTMLElement>("[data-theme]")!;
    expect(narrowRoot.style.getPropertyValue("--cx-sidebar-w")).toBe("0px");
    expect(narrowRoot.style.getPropertyValue("--cx-inspector-w")).toBe("0px");
  });

  it("unmounts hidden columns at narrow widths", () => {
    render(shell(700));
    expect(screen.queryByLabelText("Sessions")).toBeNull();
    expect(screen.queryByLabelText("Inspector")).toBeNull();
    expect(screen.getByLabelText("Main detail")).toBeDefined();
  });

  it("applies the dark theme attribute", () => {
    const layout = resolveShellLayout({
      windowWidth: 1400,
      inspectorMode: "auto",
      supportsInspector: true
    });
    const { container } = render(
      <MainShell
        mode="dark"
        layout={layout}
        sidebar={<div />}
        titleBar={<div />}
        main={<div />}
        inspector={<div />}
      />
    );
    expect(container.firstElementChild?.getAttribute("data-theme")).toBe("dark");
  });

  it("keeps tall views inside the painted shell scroll region", () => {
    const { container } = render(shell(1400));
    const root = container.firstElementChild as HTMLElement;
    const main = screen.getByLabelText("Main detail");
    expect(root.style.height).toBe("100vh");
    expect(root.style.overflow).toBe("hidden");
    expect(main.style.minHeight).toBe("0px");
    expect(main.style.overflowY).toBe("auto");
    expect(main.style.overflowX).toBe("hidden");
  });

  it("puts resize handles on the visible columns' inner edges only", () => {
    const resize = {
      value: 300,
      min: 220,
      max: 380,
      onCommit: () => {}
    };
    const wide = resolveShellLayout({
      windowWidth: 1400,
      inspectorMode: "auto",
      supportsInspector: true
    });
    const { rerender } = render(
      <MainShell
        mode="light"
        layout={wide}
        sidebar={<div />}
        titleBar={<div />}
        main={<div />}
        inspector={<div />}
        sidebarResize={resize}
        inspectorResize={resize}
      />
    );
    const sidebarHandle = screen.getByRole("separator", { name: "Resize sidebar" });
    expect(sidebarHandle.style.left).toBe("calc(var(--cx-sidebar-w) - 4px)");
    expect(screen.getByRole("separator", { name: "Resize inspector" }).style.right).toBe(
      "calc(var(--cx-inspector-w) - 4px)"
    );
    const narrow = resolveShellLayout({
      windowWidth: 700,
      inspectorMode: "auto",
      supportsInspector: true
    });
    rerender(
      <MainShell
        mode="light"
        layout={narrow}
        sidebar={<div />}
        titleBar={<div />}
        main={<div />}
        inspector={<div />}
        sidebarResize={resize}
        inspectorResize={resize}
      />
    );
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("gives the paper the float shadow, which strengthens in dark mode, and the panel none", () => {
    expect(shellCardStyle("light", "paper").boxShadow).toBe(elevation("float"));
    expect(shellCardStyle("dark", "paper").boxShadow).toBe(elevation("float"));
    expect(shellCardStyle("light", "sheet").boxShadow).toBe(elevation("float"));
    expect(ELEVATION_LAYERS.float[0].alpha.dark).toBeGreaterThan(
      ELEVATION_LAYERS.float[0].alpha.light
    );
  });

  it("fills the sheet like the window background and the paper like the panel background", () => {
    const sheet = shellCardStyle("light", "sheet");
    const paper = shellCardStyle("light", "paper");
    expect(paper.borderRadius).toBe(sheet.borderRadius);
    expect(sheet.background).toBe(paletteFor("light").windowBackground);
    expect(sheet.border).toBeUndefined();
    expect(paper.background).toBe(paletteFor("light").panelBackground);
  });

  it("insets the sheet 8 px from the window edges and the side panels", () => {
    const { container } = render(shell(1400));
    const sheet = container.querySelector<HTMLElement>("[data-sheet-card]")!;
    expect(sheet.parentElement?.style.padding).toBe("56px 8px 8px");
    expect(sheet.style.overflow).toBe("hidden auto");
  });

  it("lays the plain ground tone and leaves the side panels flat", () => {
    const { container } = render(shell(1200));
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.backgroundImage).toBe("");
    expect(root.style.backgroundColor).not.toBe("");
    const sidebar = container.querySelector<HTMLElement>("[data-sidebar-card]")!;
    expect(sidebar.style.background).toBe("");
    expect(sidebar.style.boxShadow).toBe("");
  });
});
