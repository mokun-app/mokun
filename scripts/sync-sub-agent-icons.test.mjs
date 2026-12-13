import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { diffIcons, expectedFiles, imagesetContents } from "./sync-sub-agent-icons.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contract = JSON.parse(
  readFileSync(path.join(ROOT, "contracts/sub-agent-icons.json"), "utf8")
);

describe("sub-agent icon contract", () => {
  it("has unique lowercase keys derived from unique names, and a known fallback", () => {
    const keys = contract.icons.map((i) => i.key);
    const names = contract.icons.map((i) => i.name);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(names).size).toBe(names.length);
    for (const icon of contract.icons) {
      expect(icon.key).toBe(icon.key.toLowerCase());
      expect(icon.key).toBe(icon.name.toLowerCase());
    }
    expect(keys).toContain(contract.fallback);
  });

  it("has a canonical SVG per key", () => {
    for (const { key } of contract.icons) {
      expect(existsSync(path.join(ROOT, "design/sub-agent-icons", `${key}.svg`))).toBe(true);
    }
  });

  it("writes colour imagesets without a template rendering intent", () => {
    const parsed = JSON.parse(imagesetContents("latte"));
    expect(parsed.images[0].filename).toBe("latte.svg");
    expect(parsed.properties["preserves-vector-representation"]).toBe(true);
    expect(parsed.properties["template-rendering-intent"]).toBeUndefined();
  });

  it("covers the Mac catalog, the iOS catalog and Tauri for every key", () => {
    const rels = [...expectedFiles(ROOT).keys()];
    expect(rels.length).toBe(contract.icons.length * 5);
  });

  it("keeps every client copy byte-identical to the canonical SVG, with no stale extras", () => {
    expect(diffIcons(ROOT)).toEqual({ missing: [], outdated: [], stale: [] });
  });
});
