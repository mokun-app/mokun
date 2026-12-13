import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { DIRECT_EDIT_COLORS, PAGE_OVERLAY_COLORS } from "./overlay-colors.js";

const dir = path.dirname(fileURLToPath(import.meta.url));
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/;
/** The page's own computed "transparent": compared against, never painted. */
const TRANSPARENT_PROBE = 'value === "rgba(0, 0, 0, 0)"';

describe("overlay colors", () => {
  it("keeps every painted color in overlay-colors.ts", () => {
    const sources = readdirSync(dir).filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && name !== "overlay-colors.ts"
    );
    expect(sources.length).toBeGreaterThan(5);
    for (const name of sources) {
      const lines = readFileSync(path.join(dir, name), "utf8")
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("*") && !line.includes(TRANSPARENT_PROBE));
      const hit = lines.find((line) => COLOR_LITERAL.test(line));
      expect(hit, `${name} paints a color literal; name it in overlay-colors.ts`).toBeUndefined();
    }
  });

  it("derives every tint from one selection blue and one orange", () => {
    expect(PAGE_OVERLAY_COLORS.selection).toBe(DIRECT_EDIT_COLORS.selection);
    expect(PAGE_OVERLAY_COLORS.pin).toBe(DIRECT_EDIT_COLORS.margin);
    expect(PAGE_OVERLAY_COLORS.hoverFill).toMatch(/^rgba\(37,99,235,/);
    expect(PAGE_OVERLAY_COLORS.pinOutline).toMatch(/^rgba\(234,88,12,/);
  });
});
