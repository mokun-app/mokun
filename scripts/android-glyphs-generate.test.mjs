import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, loadCodepoints, renderOutputs } from "./design/generate-android-glyphs.mjs";

const contract = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "contracts/ui-actions.json"), "utf8")
);

describe("android glyph table", () => {
  it("is fresh — run `npm run android-glyphs:generate` after editing contracts/ui-actions.json", () => {
    for (const [rel, text] of renderOutputs().outputs) {
      const file = path.join(REPO_ROOT, rel);
      expect(existsSync(file), `${rel} is missing: run npm run android-glyphs:generate`).toBe(true);
      expect(readFileSync(file, "utf8") === text, `${rel} is stale`).toBe(true);
    }
  });

  it("resolves every contract glyph, toggled states included, and rejects an unknown one", () => {
    const [text] = renderOutputs().outputs.values();
    for (const action of contract.actions) {
      expect(text).toContain(`"${action.id}" to UiActionSpec(`);
      if (action.on) expect(text).toContain(`"${action.on.label}"`);
    }
    for (const glyph of contract.glyphs) expect(text).toContain(`"${glyph.id}" to 0x`);
    const empty = new Map();
    expect(() => renderOutputs(contract, empty)).toThrow(/no codepoint/);
  });

  it("reads the Tauri table with the codepoints the font carries", () => {
    const table = loadCodepoints(
      'const UI_GLYPHS: R = {\n  plus: 0xe3d4,\n  "arrows-out": 0xe0a2\n};'
    );
    expect(table.get("plus")).toBe(0xe3d4);
    expect(table.get("arrows-out")).toBe(0xe0a2);
  });
});
