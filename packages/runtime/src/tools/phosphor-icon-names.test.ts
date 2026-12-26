import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, it, expect } from "vitest";
import { parseSource, topLevelConst } from "../../../../scripts/release/source-ast.mjs";
import { PHOSPHOR_ICON_NAMES } from "./phosphor-icon-names.generated.js";
import {
  PHOSPHOR_FALLBACK_ICON,
  phosphorIconName,
  resolvePhosphorIcon
} from "./phosphor-icon-resolve.js";

describe("phosphor icon name set", () => {
  it("contains the pinned regular-weight icon set", () => {
    expect(PHOSPHOR_ICON_NAMES.size).toBe(1530);
    expect(PHOSPHOR_ICON_NAMES.has("ph-house")).toBe(true);
    expect(PHOSPHOR_ICON_NAMES.has("ph-chart-line-up")).toBe(true);
  });

  it("falls back to a real icon", () => {
    expect(PHOSPHOR_ICON_NAMES.has(PHOSPHOR_FALLBACK_ICON)).toBe(true);
  });
});

describe("resolvePhosphorIcon", () => {
  it("leaves valid icon names and weight classes untouched", () => {
    expect(resolvePhosphorIcon("ph-house")).toEqual({ ok: true });
    expect(resolvePhosphorIcon("ph-fill")).toEqual({ ok: true });
    expect(resolvePhosphorIcon("ph")).toEqual({ ok: true });
    expect(resolvePhosphorIcon("not-an-icon")).toEqual({ ok: true });
  });

  it("maps common sister-library aliases to the Phosphor spelling", () => {
    expect(resolvePhosphorIcon("ph-home")).toEqual({ ok: false, repaired: "ph-house" });
    expect(resolvePhosphorIcon("ph-search")).toEqual({
      ok: false,
      repaired: "ph-magnifying-glass"
    });
    expect(resolvePhosphorIcon("ph-settings")).toEqual({ ok: false, repaired: "ph-gear" });
  });

  it("snaps a typo to the nearest real icon", () => {
    expect(resolvePhosphorIcon("ph-hearrt")).toEqual({ ok: false, repaired: "ph-heart" });
    expect(resolvePhosphorIcon("ph-calender")).toEqual({ ok: false, repaired: "ph-calendar" });
  });

  it("falls back to a safe generic icon when a guess is unrecoverable", () => {
    const res = resolvePhosphorIcon("ph-zzqzzqzzq");
    expect(res.ok).toBe(false);
    expect(res.repaired).toBe(PHOSPHOR_FALLBACK_ICON);
  });
});

describe("phosphorIconName", () => {
  it("accepts every shape models write for a real icon", () => {
    for (const value of [
      "users",
      "ph-users",
      "ph ph-users",
      "ph-bold ph-users",
      "Users",
      "ti-users",
      "ti ti-users"
    ]) {
      expect(phosphorIconName(value), value).toBe("ph-users");
    }
    expect(phosphorIconName("thermometer-hot")).toBe("ph-thermometer-hot");
    expect(phosphorIconName("currency_eur")).toBe("ph-currency-eur");
  });

  it("maps sister-library spellings and variant suffixes", () => {
    expect(phosphorIconName("droplet")).toBe("ph-drop");
    expect(phosphorIconName("ti-trending-up")).toBe("ph-trend-up");
    expect(phosphorIconName("heart-fill")).toBe("ph-heart");
    expect(phosphorIconName("ti-tools-kitchen-2")).toBe("ph-fork-knife");
    expect(phosphorIconName("ti-book-2")).toBe("ph-book");
  });

  it("returns undefined for names it cannot resolve without guessing", () => {
    expect(phosphorIconName("zzqzzq")).toBeUndefined();
    expect(phosphorIconName("")).toBeUndefined();
    expect(phosphorIconName(42)).toBeUndefined();
  });

  it("only maps aliases to real icons", async () => {
    const file = fileURLToPath(new URL("./phosphor-icon-resolve.ts", import.meta.url));
    const table = topLevelConst(
      parseSource(await readFile(file, "utf8"), file),
      "PHOSPHOR_ALIASES"
    );
    expect(table && ts.isObjectLiteralExpression(table)).toBe(true);
    const targets = (table as ts.ObjectLiteralExpression).properties.flatMap((property) =>
      ts.isPropertyAssignment(property) && ts.isStringLiteralLike(property.initializer)
        ? [property.initializer.text]
        : []
    );
    expect(targets.length).toBeGreaterThan(50);
    for (const target of targets) expect(PHOSPHOR_ICON_NAMES.has(target), target).toBe(true);
  });
});
