import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SEARCH_TOOLS_PIN,
  TAURI_TARGETS,
  resolveSearchToolAsset,
  shipsSearchTools
} from "./stage-search-tools.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pin = JSON.parse(readFileSync(path.join(ROOT, SEARCH_TOOLS_PIN), "utf8"));

const HEX = "a".repeat(64);
const sample = {
  name: "ripgrep",
  repo: "BurntSushi/ripgrep",
  targets: {
    "x86_64-pc-windows-msvc": {
      asset: "ripgrep-16.0.0-x86_64-pc-windows-msvc.zip",
      url: "https://github.com/BurntSushi/ripgrep/releases/download/16.0.0/ripgrep-16.0.0-x86_64-pc-windows-msvc.zip",
      sha256: HEX,
      binaryPath: "ripgrep-16.0.0-x86_64-pc-windows-msvc/rg.exe",
      binarySha256: HEX
    }
  }
};

describe("search tools pin", () => {
  it("pins rg and ast-grep for every Tauri target, with digests", () => {
    expect(pin.tools.map((tool) => tool.binary)).toEqual(["rg", "ast-grep"]);
    for (const tool of pin.tools) {
      for (const target of TAURI_TARGETS) {
        const entry = resolveSearchToolAsset(tool, target);
        const exe = target.endsWith("-pc-windows-msvc") ? `${tool.binary}.exe` : tool.binary;
        expect(path.posix.basename(entry.binaryPath)).toBe(exe);
      }
    }
    // ripgrep's archives carry its licences; ast-grep's text is pinned from the repository.
    expect(pin.tools[0].targets["aarch64-pc-windows-msvc"].licenses.length).toBeGreaterThan(0);
    expect(pin.tools[1].licenseText.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("stages for Linux and Windows only; macOS bundles Homebrew's", () => {
    expect(shipsSearchTools("aarch64-pc-windows-msvc")).toBe(true);
    expect(shipsSearchTools("x86_64-unknown-linux-gnu")).toBe(true);
    expect(shipsSearchTools("aarch64-apple-darwin")).toBe(false);
  });

  it("refuses an incomplete entry or a download outside the tool's own releases", () => {
    expect(resolveSearchToolAsset(sample, "x86_64-pc-windows-msvc").binaryPath).toContain("rg.exe");
    expect(() => resolveSearchToolAsset(sample, "aarch64-pc-windows-msvc")).toThrow(/no asset/);
    const bad = structuredClone(sample);
    bad.targets["x86_64-pc-windows-msvc"].url = "https://example.com/rg.zip";
    expect(() => resolveSearchToolAsset(bad, "x86_64-pc-windows-msvc")).toThrow(/not a/);
    const short = structuredClone(sample);
    short.targets["x86_64-pc-windows-msvc"].binarySha256 = "abc";
    expect(() => resolveSearchToolAsset(short, "x86_64-pc-windows-msvc")).toThrow(/sha256/);
  });
});
