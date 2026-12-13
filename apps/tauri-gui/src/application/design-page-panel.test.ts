import { describe, expect, it } from "vitest";
import type { StorageLike } from "./storage.js";
import {
  DESIGN_PAGE_PANEL_WIDTH,
  designSidebarMode,
  DESIGN_PAGE_TABS,
  pagePanelChoiceSet,
  pagePanelDesignShown,
  pagePanelDragMaximum,
  pagePanelInitial,
  pagePanelOpen,
  pagePanelPresentation,
  pagePanelShown,
  pagePanelWidth,
  readPagePanelPrefs,
  writePagePanelWidth
} from "./design-page-panel.js";

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

const fresh = pagePanelInitial;

describe("what the panel shows", () => {
  it("has three fixed tabs and starts every design on Change", () => {
    expect(DESIGN_PAGE_TABS).toEqual(["change", "comments", "history"]);
    const state = pagePanelDesignShown(fresh(), "site");
    expect(state).toEqual({ designId: "site", tab: "change" });
    expect(pagePanelDesignShown({ ...state, tab: "history" }, "deck")).toEqual({
      designId: "deck",
      tab: "change"
    });
    expect(pagePanelDesignShown(state, "site")).toBe(state);
  });

  it("remembers the user's choice per design", () => {
    const choices = pagePanelChoiceSet({}, "site", false);
    expect(choices).toEqual({ site: false });
    expect(pagePanelChoiceSet(choices, "site", false)).toBe(choices);
    expect(pagePanelChoiceSet(choices, "deck", true)).toEqual({ site: false, deck: true });
  });
});

describe("open by default", () => {
  const input = (rowWidth: number | null, hasPage = true) => ({
    rowWidth,
    panelWidth: 300,
    hasPage
  });

  it("opens while the page keeps its standard width beside the panel", () => {
    expect(pagePanelOpen(undefined, input(860))).toBe(true);
    expect(pagePanelOpen(undefined, input(859))).toBe(false);
  });

  it("stays closed before the row is measured and while there is no page", () => {
    expect(pagePanelOpen(undefined, input(null))).toBe(false);
    expect(pagePanelOpen(undefined, input(1400, false))).toBe(false);
  });

  it("gives way to what the user chose, either way", () => {
    expect(pagePanelOpen(false, input(1400))).toBe(false);
    expect(pagePanelOpen(true, input(400))).toBe(true);
  });
});

describe("what is stored", () => {
  it("survives a relaunch: the width only", () => {
    const storage = memory();
    writePagePanelWidth(storage, 333.4);
    expect(readPagePanelPrefs(storage)).toEqual({ width: 333 });
    writePagePanelWidth(storage, null);
    expect(readPagePanelPrefs(storage).width).toBeNull();
  });

  it("starts on the standard width when nothing or garbage is stored", () => {
    expect(readPagePanelPrefs(null)).toEqual({ width: null });
    const storage = memory();
    storage.setItem("mokun.designPagePanelWidth", JSON.stringify("wide"));
    expect(readPagePanelPrefs(storage)).toEqual({ width: null });
  });
});

describe("fill mode", () => {
  it("collapses the panel and the design tree, and gives both back", () => {
    expect(pagePanelShown(true, false)).toBe(true);
    expect(pagePanelShown(true, true)).toBe(false);
    expect(pagePanelShown(false, false)).toBe(false);
    expect(designSidebarMode("auto", true)).toBe("hidden");
    expect(designSidebarMode("auto", false)).toBe("auto");
    expect(designSidebarMode("hidden", false)).toBe("hidden");
  });
});

describe("widths", () => {
  const { minimum, standard, maximum } = DESIGN_PAGE_PANEL_WIDTH;

  it("is the standard width until dragged, kept inside its range", () => {
    expect(pagePanelWidth(null, null)).toBe(standard);
    expect(pagePanelWidth(100, 2000)).toBe(minimum);
    expect(pagePanelWidth(900, 2000)).toBe(maximum);
    expect(pagePanelWidth(380, 2000)).toBe(380);
  });

  it("docks while the page keeps 360, else lies over the page's edge", () => {
    expect(pagePanelPresentation(660, 300)).toBe("docked");
    expect(pagePanelPresentation(659, 300)).toBe("overlay");
    expect(pagePanelPresentation(null, 300)).toBe("docked");
    expect(pagePanelPresentation(0, 300)).toBe("docked");
  });

  it("caps an overlaid panel at the row minus 48, never below 260", () => {
    expect(pagePanelWidth(440, 400)).toBe(352);
    expect(pagePanelWidth(300, 320)).toBe(272);
    expect(pagePanelWidth(300, 200)).toBe(minimum);
    expect(pagePanelWidth(300, 900)).toBe(300);
  });

  it("lets the drag grow the panel while the page keeps 360, inside the range", () => {
    expect(pagePanelDragMaximum(1000)).toBe(maximum);
    expect(pagePanelDragMaximum(700)).toBe(340);
    expect(pagePanelDragMaximum(500)).toBe(minimum);
    expect(pagePanelDragMaximum(null)).toBe(maximum);
  });
});
