// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { paletteFor } from "../theme/tokens.js";
import { fireEvent, render, screen } from "@testing-library/react";
import { ContextMenu, menuSurfaceStyle, type MenuEntry } from "./Menu.js";
import { setUiPlatform } from "../ui-platform.js";

function entries(onRename: () => void, onDelete: () => void): MenuEntry[] {
  return [
    { kind: "item", id: "rename", label: "Rename", onSelect: onRename },
    { kind: "item", id: "dup", label: "Duplicate", disabled: true, onSelect: () => {} },
    { kind: "separator", id: "sep" },
    { kind: "item", id: "delete", label: "Delete", destructive: true, onSelect: onDelete }
  ];
}

describe("ContextMenu", () => {
  it("roves over enabled items and activates with Enter", () => {
    const onDelete = vi.fn();
    const onClose = vi.fn();
    render(
      <ContextMenu
        mode="light"
        label="Row actions"
        x={10}
        y={10}
        entries={entries(() => {}, onDelete)}
        onClose={onClose}
      />
    );
    const menu = screen.getByRole("menu", { name: "Row actions" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "Enter" });
    expect(onDelete).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("ignores disabled items and closes on outside pointerdown", () => {
    const onClose = vi.fn();
    render(
      <ContextMenu
        mode="dark"
        label="Row actions"
        x={10}
        y={10}
        entries={entries(
          () => {},
          () => {}
        )}
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalled();
  });

  it("renders rich tile rows with a described subtitle and keeps keyboard roving", () => {
    const onMemory = vi.fn();
    render(
      <ContextMenu
        mode="light"
        label="Customize"
        x={10}
        y={10}
        width={290}
        initialFocus="first"
        entries={[
          { kind: "header", id: "note", label: "What Mokun works with.", note: true },
          {
            kind: "item",
            id: "providers",
            label: "Providers",
            icon: "globe",
            tile: { subtitle: "Models, endpoints and API keys", checked: true },
            onSelect: () => {}
          },
          {
            kind: "item",
            id: "memory",
            label: "Memory",
            icon: "brain",
            tile: { subtitle: "What Mokun remembers about you" },
            onSelect: onMemory
          }
        ]}
        onClose={() => {}}
      />
    );
    const providers = screen.getByRole("menuitem", { name: "Providers" });
    expect(providers.getAttribute("aria-current")).toBe("page");
    const described = document.getElementById(String(providers.getAttribute("aria-describedby")));
    expect(described?.textContent).toBe("Models, endpoints and API keys");
    const menu = screen.getByRole("menu", { name: "Customize" });
    expect(menu.style.width).toBe("290px");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "Enter" });
    expect(onMemory).toHaveBeenCalled();
  });
});

describe("ContextMenu highlight", () => {
  const highlighted = (): HTMLElement => {
    const menu = screen.getByRole("menu", { name: "Row actions" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    return screen.getByRole("menuitem", { name: "Rename" });
  };
  const open = (): void => {
    render(
      <ContextMenu
        mode="light"
        label="Row actions"
        x={10}
        y={10}
        entries={entries(
          () => {},
          () => {}
        )}
        onClose={() => {}}
      />
    );
  };

  it("fills the row with the accent and flips its text on macOS", () => {
    open();
    const before = screen.getByRole("menuitem", { name: "Rename" }).style.color;
    const row = highlighted();
    expect(row.style.background).not.toContain("rgba");
    expect(row.style.color).not.toBe(before);
  });

  it("washes the row neutrally and keeps the text colour on Windows", () => {
    setUiPlatform("windows");
    try {
      open();
      const before = screen.getByRole("menuitem", { name: "Rename" }).style.color;
      const row = highlighted();
      expect(row.style.color).toBe(before);
      expect(row.style.background).toContain("rgba");
    } finally {
      setUiPlatform("macos");
    }
  });
});

describe("menuSurfaceStyle", () => {
  afterEach(() => setUiPlatform("macos"));

  it("is solid on Linux, where WebKitGTK does not blur an iframe behind it", () => {
    setUiPlatform("linux");
    expect(menuSurfaceStyle("light").background).toBe(paletteFor("light").chromeRaised);
    setUiPlatform("windows");
    expect(menuSurfaceStyle("light").background).not.toBe(paletteFor("light").chromeRaised);
  });
});
