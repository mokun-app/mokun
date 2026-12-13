// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { resolveShellLayout } from "../../application/derived/shell-layout.js";
import { buildAppMenu } from "../../application/app-menu-model.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { WindowChrome, type WindowChromeProps } from "./WindowChrome.js";
import { SurfaceModeSwitcher } from "./SurfaceModeSwitcher.js";

function chrome(
  platform: DesktopPlatform,
  windowWidth = 1920,
  extras: Partial<
    Pick<WindowChromeProps, "terminal" | "browser" | "companionSwitch" | "modeSwitch" | "panels">
  > = {},
  companion: "none" | "canvas" = "none"
) {
  const toggleInspector = vi.fn();
  const toggleSidebar = vi.fn();
  const layout = resolveShellLayout({
    windowWidth,
    inspectorMode: "auto",
    supportsInspector: true,
    companion
  });
  render(
    <WindowChrome
      mode="light"
      platform={platform}
      layout={layout}
      panels={{
        open: null,
        close: () => {},
        toggleInspector,
        toggleSidebar,
        railShown: false,
        inspectorAvailable: true,
        inspectorShown: layout.showsRightInspector,
        pagePanel: false,
        railRef: { current: null },
        openRail: () => {},
        revealInspector: () => {}
      }}
      inspectorAvailable
      sidebar={<div />}
      inspector={<div />}
      sidebarWidth={272}
      inspectorWidth={320}
      railWidth={0}
      {...extras}
      menuSections={buildAppMenu({
        platform,
        connected: true,
        incognitoAvailable: true,
        hasExportableMessages: false,
        generating: false,
        terminalVisible: false,
        inspectorAvailable: true,
        canvasOpen: false,
        canvasExpanded: false,
        activeFileRevealable: false,
        updatesAvailable: false,
        updateReadyVersion: null
      })}
      onCommand={() => {}}
    />
  );
  return { toggleInspector, toggleSidebar };
}

describe("WindowChrome", () => {
  it("centers the mode switch on the window, whatever columns are open", () => {
    // 1470 + canvas: sidebar shown, inspector retired — the chat column is off-center.
    chrome("macos", 1470, { modeSwitch: <button type="button">Chat</button> }, "canvas");
    const slot = screen.getByRole("button", { name: "Chat" }).parentElement!;
    expect(slot.style.left).toBe("50%");
    expect(slot.style.transform).toBe("translate(-50%, -50%)");
  });

  it("shows the Swift sidebar.trailing toggle and traffic lights on macOS", () => {
    const { toggleInspector } = chrome("macos");
    fireEvent.click(screen.getByRole("button", { name: "Hide inspector" }));
    expect(toggleInspector).toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Window controls" })).toBeDefined();
    expect(screen.queryByRole("menubar")).toBeNull();
    // The sidebar toggle is always present at the leading edge.
    expect(screen.getByRole("button", { name: "Hide sidebar" })).toBeDefined();
  });

  it("draws no inspector toggle where the toggle drives the Design page panel (its bar owns it)", () => {
    chrome("macos", 1470, {
      panels: {
        open: null,
        close: () => {},
        toggleInspector: () => {},
        toggleSidebar: () => {},
        railShown: false,
        inspectorAvailable: true,
        inspectorShown: true,
        pagePanel: true,
        railRef: { current: null },
        openRail: () => {},
        revealInspector: () => {}
      }
    });
    expect(screen.queryByRole("button", { name: /inspector|page panel/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Hide sidebar" })).toBeDefined();
  });

  it("adds the terminal toggle and the exclusive Chat | Canvas switch when asked", () => {
    const onToggle = vi.fn();
    const onFocus = vi.fn();
    chrome(
      "macos",
      700,
      {
        terminal: { open: true, onToggle },
        companionSwitch: { kind: "canvas", focus: "companion", onFocus }
      },
      "canvas"
    );
    fireEvent.click(screen.getByRole("button", { name: "Hide terminal" }));
    expect(onToggle).toHaveBeenCalled();
    const group = screen.getByRole("radiogroup", { name: "Show chat or companion" });
    expect(group.textContent).toBe("ChatCanvas");
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    expect(onFocus).toHaveBeenCalledWith("chat");
  });

  it("groups browser, terminal and inspector in one capsule, open panels selected", () => {
    chrome("macos", 1920, {
      terminal: { open: true, onToggle: () => {} },
      browser: { open: false, active: true, onToggle: () => {} }
    });
    const group = document.querySelector("[data-view-group]") as HTMLElement;
    const segments = [...group.querySelectorAll<HTMLElement>("[data-segment]")];
    expect(segments.map((segment) => segment.dataset.segment)).toEqual([
      "browser",
      "terminal",
      "inspector"
    ]);
    expect(segments.map((segment) => segment.getAttribute("aria-pressed"))).toEqual([
      "false",
      "true",
      "true"
    ]);
    expect(group.querySelector("[data-browser-activity]")).not.toBeNull();
    expect(group.style.height).toBe("24px");
  });

  it("hides the companion switch while chat and companion split", () => {
    chrome(
      "macos",
      1920,
      { companionSwitch: { kind: "editor", focus: "companion", onFocus: () => {} } },
      "canvas"
    );
    expect(screen.queryByRole("radiogroup", { name: "Show chat or companion" })).toBeNull();
  });

  it("adds the app menu button and caption buttons on Windows", () => {
    chrome("windows");
    expect(screen.queryByRole("menubar")).toBeNull();
    expect(screen.getByRole("button", { name: "Application menu" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Minimize window" })).toBeDefined();
  });

  it("offers the primary menu on Linux and the compact sidebar button when narrow", () => {
    const { toggleSidebar } = chrome("linux", 700);
    expect(screen.getByRole("button", { name: "Application menu" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Show sidebar" }));
    expect(toggleSidebar).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Show inspector" })).toBeDefined();
  });
});

describe("WindowChrome titlebar fit", () => {
  const original = HTMLElement.prototype.getBoundingClientRect;
  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = original;
  });

  /** Lays the clusters out for a window `width` wide: the labelled switch is wider than the icon-only one. */
  function layoutFor(width: number): void {
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const rect = (left: number, w: number): DOMRect =>
        ({ left, right: left + w, width: w, top: 0, bottom: 56, height: 56 }) as DOMRect;
      if (this.hasAttribute("data-mode-switch")) {
        const w = this.textContent?.includes("Chat") ? 280 : 120;
        return rect((width - w) / 2, w);
      }
      if (this.hasAttribute("data-chrome-trailing")) return rect(width - 240, 240);
      if (this.hasAttribute("data-chrome-leading")) return rect(0, 120);
      return rect(0, 0);
    };
  }

  const modeSwitch = <SurfaceModeSwitcher mode="light" selected="chat" onSelect={() => {}} />;

  it("sheds labels when the centered switch meets the trailing cluster at 640 px", () => {
    layoutFor(640);
    chrome("windows", 640, { modeSwitch });
    expect(screen.getByRole("radio", { name: "Chat" }).textContent).not.toContain("Chat");
    expect(screen.getByRole("radio", { name: "Code" }).getAttribute("aria-label")).toBe("Code");
  });

  it("keeps the labels at 800 px", () => {
    layoutFor(800);
    chrome("windows", 800, { modeSwitch });
    expect(screen.getByRole("radio", { name: "Chat" }).textContent).toContain("Chat");
  });
});
