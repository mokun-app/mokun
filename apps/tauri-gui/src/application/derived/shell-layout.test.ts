import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compactPanelHeight,
  inspectorDragMaximum,
  resolveShellLayout,
  SHELL_METRICS,
  sidebarDragMaximum,
  terminalMaximumHeight,
  type ShellLayout,
  type ShellLayoutInput
} from "./shell-layout.js";

// `contracts/shell-layout.json` is the cross-client table: Swift
// `MainShellLayoutContractTests` asserts the same metrics and cases.
const contract = JSON.parse(
  readFileSync(new URL("../../../../../contracts/shell-layout.json", import.meta.url), "utf8")
) as {
  metrics: Record<string, number>;
  cases: { name: string; input: ShellLayoutInput; expected: ShellLayout }[];
};

describe("contracts/shell-layout.json", () => {
  it("pins every shell metric", () => {
    expect({ ...SHELL_METRICS }).toEqual(contract.metrics);
  });

  it.each(contract.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(resolveShellLayout(c.input)).toEqual(c.expected);
  });
});

describe("resolveShellLayout", () => {
  it("keeps a sidebar that outranks the companion at every window width that allows it", () => {
    for (let width = SHELL_METRICS.minimumWindowWidth; width <= 3200; width += 10) {
      const layout = resolveShellLayout({
        windowWidth: width,
        inspectorMode: "hidden",
        supportsInspector: false,
        companion: "browser",
        sidebarOutranksCompanion: true
      });
      expect(layout.showsLeftSidebar).toBe(layout.widthAllowsLeftSidebar);
      expect(layout.companion.showsChat || layout.companion.showsCompanion).toBe(true);
    }
  });

  it("never hides the chat without a visible exclusive presentation", () => {
    for (let width = SHELL_METRICS.minimumWindowWidth; width <= 3200; width += 10) {
      for (const companion of ["canvas", "editor"] as const) {
        const layout = resolveShellLayout({
          windowWidth: width,
          inspectorMode: "auto",
          supportsInspector: true,
          companion
        });
        if (layout.companion.presentation === "split") {
          expect(layout.companion.chatWidth).toBeGreaterThanOrEqual(
            SHELL_METRICS.companionChatMinWidth
          );
          expect(layout.companion.chatWidth + layout.companion.companionWidth).toBe(
            layout.middleWidth
          );
        } else {
          expect(layout.companion.presentation).toBe("exclusive");
          expect(layout.companion.allowsSplit).toBe(false);
        }
      }
    }
  });

  it("puts the middle column's center plus its axis offset on the window center", () => {
    for (let width = SHELL_METRICS.minimumWindowWidth; width <= 3200; width += 10) {
      for (const inspectorMode of ["auto", "shown", "hidden"] as const) {
        const layout = resolveShellLayout({
          windowWidth: width,
          inspectorMode,
          supportsInspector: true,
          sidebarWidth: 300
        });
        expect(layout.leftWidth + layout.middleWidth / 2 + layout.windowAxisOffset).toBeCloseTo(
          width / 2
        );
      }
    }
    const canvas = resolveShellLayout({
      windowWidth: 2000,
      inspectorMode: "auto",
      supportsInspector: true,
      companion: "canvas"
    });
    expect(canvas.showsLeftSidebar).toBe(true);
    expect(canvas.windowAxisOffset).toBe(0);
  });

  it("restores the columns once the companion closes", () => {
    const withCanvas = resolveShellLayout({
      windowWidth: 1470,
      inspectorMode: "auto",
      supportsInspector: true,
      companion: "canvas"
    });
    const closed = resolveShellLayout({
      windowWidth: 1470,
      inspectorMode: "auto",
      supportsInspector: true
    });
    expect(withCanvas.showsRightInspector).toBe(false);
    expect(closed.showsRightInspector).toBe(true);
  });

  it("bounds column drags so the detail keeps its minimum", () => {
    const layout = resolveShellLayout({
      windowWidth: 1000,
      inspectorMode: "shown",
      sidebarMode: "hidden",
      supportsInspector: true
    });
    // Sidebar hidden: 1000 - 420 = 580 is capped at the 480 inspector maximum.
    expect(inspectorDragMaximum(layout, 1000)).toBe(480);
    // Inspector shown at 320: 1000 - 320 - 420 = 260 stays above the 220 minimum.
    expect(sidebarDragMaximum(layout, 1000)).toBe(260);
  });
});

describe("compactPanelHeight / terminalMaximumHeight", () => {
  it("caps compact panels and reserves transcript room", () => {
    expect(compactPanelHeight(500)).toBe(500 - 56 - 16);
    expect(compactPanelHeight(1000)).toBe(720);
    expect(compactPanelHeight(5000)).toBe(720);
    // 30% of 1000 capped at 600.
    expect(terminalMaximumHeight(1000)).toBe(300);
    expect(terminalMaximumHeight(5000)).toBe(600);
  });
});
