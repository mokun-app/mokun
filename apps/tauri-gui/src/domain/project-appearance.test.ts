import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROJECT_COLOR_ID,
  DEFAULT_PROJECT_ICON_ID,
  PROJECT_COLORS,
  PROJECT_ICON_CATALOG,
  nameColorId,
  projectColorHex,
  projectIconGlyph,
  resolveProjectColor,
  resolveProjectIcon
} from "./project-appearance.js";

describe("project-appearance", () => {
  it("resolves known icon ids and falls back to the folder default", () => {
    expect(resolveProjectIcon("code")).toMatchObject({ label: "Code", codePoint: 0xe1bc });
    expect(resolveProjectIcon("does-not-exist").id).toBe(DEFAULT_PROJECT_ICON_ID);
    expect(resolveProjectIcon(null).id).toBe(DEFAULT_PROJECT_ICON_ID);
    expect(resolveProjectIcon(undefined).id).toBe(DEFAULT_PROJECT_ICON_ID);
  });

  it("maps the icon codepoint to the Phosphor glyph character", () => {
    expect(projectIconGlyph("folder")).toBe(String.fromCodePoint(0xe24a));
    expect(projectIconGlyph("missing")).toBe(String.fromCodePoint(0xe24a));
  });

  it("resolves palette colors with theme-specific hexes", () => {
    expect(projectColorHex("teal", "light")).toBe("#3B948F");
    expect(projectColorHex("teal", "dark")).toBe("#67BDB4");
    expect(resolveProjectColor("missing").id).toBe(DEFAULT_PROJECT_COLOR_ID);
    expect(projectColorHex(null, "light")).toBe("#F08B42");
  });

  it("keeps the catalog ids unique", () => {
    const ids = PROJECT_ICON_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    const colorIds = PROJECT_COLORS.map((entry) => entry.id);
    expect(new Set(colorIds).size).toBe(colorIds.length);
  });

  it("picks a code folder's colour from its name the way the Mac does", () => {
    // Expected ids from the Swift FNV-1a over the UTF-8 bytes (`CodeWorkspaceTree.displayColorId`).
    expect(nameColorId("orbit")).toBe("slate");
    expect(nameColorId("ledger")).toBe("indigo");
    expect(nameColorId("Grüße")).toBe("amber");
    expect(nameColorId("mokun")).toBe("terracotta");
  });
});
