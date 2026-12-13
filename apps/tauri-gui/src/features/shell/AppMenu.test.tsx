// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { buildAppMenu } from "../../application/app-menu-model.js";
import { AppMenu } from "./AppMenu.js";

function sections(platform: "windows" | "linux") {
  return buildAppMenu({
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
  });
}

function renderMenu(platform: "windows" | "linux" | "macos", onCommand = vi.fn()) {
  render(
    <AppMenu
      mode="light"
      platform={platform}
      sections={sections(platform === "macos" ? "windows" : platform)}
      onCommand={onCommand}
    />
  );
  return onCommand;
}

describe("AppMenu", () => {
  it.each(["windows", "linux"] as const)(
    "renders one menu button on %s whose items dispatch the shared commands",
    (platform) => {
      const onCommand = renderMenu(platform);
      expect(screen.queryByRole("menubar")).toBeNull();
      const button = screen.getByRole("button", { name: "Application menu" });
      expect(button.getAttribute("aria-haspopup")).toBe("menu");
      expect(button.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(button);
      expect(button.getAttribute("aria-expanded")).toBe("true");
      const menu = screen.getByRole("menu", { name: "Application menu" });
      expect(menu.textContent).toContain("Toggle inspector");
      expect(menu.textContent).toContain("Ctrl+Alt+I");
      fireEvent.click(screen.getByRole("menuitem", { name: /Toggle inspector/ }));
      expect(onCommand).toHaveBeenCalledWith("toggle-inspector");
      expect(screen.queryByRole("menu")).toBeNull();
    }
  );

  it("renders nothing on macOS, which keeps the native menu bar", () => {
    const { container } = render(
      <AppMenu mode="light" platform="macos" sections={sections("windows")} onCommand={vi.fn()} />
    );
    expect(container.textContent).toBe("");
  });

  it("opens with F10 on both platforms, activates from the keyboard and closes with Escape", () => {
    for (const platform of ["windows", "linux"] as const) {
      const onCommand = renderMenu(platform);
      fireEvent.keyDown(document, { key: "F10", code: "F10" });
      const menu = screen.getByRole("menu", { name: "Application menu" });
      fireEvent.keyDown(menu, { key: "End" });
      fireEvent.keyDown(menu, { key: "Enter" });
      expect(onCommand).toHaveBeenCalledWith("about");
      fireEvent.keyDown(document, { key: "F10", code: "F10" });
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Application menu" }));
      document.body.innerHTML = "";
    }
  });

  it("toggles with Alt pressed alone on Windows only", () => {
    renderMenu("windows");
    fireEvent.keyDown(document, { key: "Alt", code: "AltLeft", altKey: true });
    fireEvent.keyUp(document, { key: "Alt", code: "AltLeft" });
    expect(screen.getByRole("menu", { name: "Application menu" })).toBeDefined();
    fireEvent.keyDown(document, { key: "Alt", code: "AltLeft", altKey: true });
    fireEvent.keyUp(document, { key: "Alt", code: "AltLeft" });
    expect(screen.queryByRole("menu")).toBeNull();
    // Alt+Tab-style chords leave the menu alone.
    fireEvent.keyDown(document, { key: "Alt", code: "AltLeft", altKey: true });
    fireEvent.keyDown(document, { key: "Tab", code: "Tab", altKey: true });
    fireEvent.keyUp(document, { key: "Alt", code: "AltLeft" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("ignores a lone Alt press on Linux", () => {
    renderMenu("linux");
    fireEvent.keyDown(document, { key: "Alt", code: "AltLeft", altKey: true });
    fireEvent.keyUp(document, { key: "Alt", code: "AltLeft" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
