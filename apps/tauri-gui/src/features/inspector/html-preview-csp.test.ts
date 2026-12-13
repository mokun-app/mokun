import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Fenced ```html snippets in chat (`HtmlSnippetBlock`) are a `sandbox=""`
 * srcdoc iframe inside the main webview. An about:srcdoc document inherits
 * the embedder's policy container, so the app CSP from `tauri.conf.json`
 * governs its subresources: no remote images, styles, fonts or media, and no
 * fetch (scripts are off anyway). A link click inside the frame is a nested
 * navigation checked against `frame-src`, so remote pages cannot load there
 * either. Live HTML pages (Canvas, inspector Preview, the Design tab) are
 * frames on the `mokun-design:` scheme instead: each answer carries the
 * runtime's viewer CSP plus `sandbox allow-scripts allow-modals allow-forms`
 * (`src-tauri/src/design_preview.rs`).
 */

interface TauriConf {
  app: { security: { csp: string; devCsp: string } };
}

const conf = JSON.parse(
  readFileSync(new URL("../../../src-tauri/tauri.conf.json", import.meta.url), "utf8")
) as TauriConf;

function directives(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out.set(name.toLowerCase(), sources);
  }
  return out;
}

/** Effective sources for a fetch directive (CSP3 fallback lists). */
function effective(policy: Map<string, string[]>, name: string): string[] {
  const fallbacks: Record<string, string[]> = {
    "img-src": ["img-src", "default-src"],
    "connect-src": ["connect-src", "default-src"],
    "font-src": ["font-src", "default-src"],
    "media-src": ["media-src", "default-src"],
    "style-src": ["style-src", "default-src"],
    "frame-src": ["frame-src", "child-src", "default-src"]
  };
  for (const candidate of fallbacks[name] ?? [name]) {
    const sources = policy.get(candidate);
    if (sources) return sources;
  }
  return ["*"];
}

const MAP_TILE_HOST = "https://tiles.openfreemap.org";

function remoteSources(sources: string[], allowDevServer: boolean): string[] {
  return sources.filter((source) => {
    const lower = source.toLowerCase();
    if (lower === "*" || lower === "https:" || lower === "http:") return true;
    if (!/^(https?|wss?):/.test(lower)) return false;
    if (lower === "http://ipc.localhost") return false;
    // MCP App host pages (`src-tauri/src/mcp_app_view.rs`): staged by token,
    // served with `sandbox allow-scripts` — the Windows form of the scheme.
    if (lower === "http://mokun-mcp-app.localhost") return false;
    // Page frames (`src-tauri/src/design_preview.rs`: Design preview, Canvas,
    // inspector): staged by token, proxied page folder, served with
    // `sandbox allow-scripts allow-modals allow-forms`.
    if (lower === "http://mokun-design.localhost") return false;
    // Canvas recordings (`src-tauri/src/media_stream.rs`): staged by token,
    // main webview only — the Windows form of the scheme.
    if (lower === "http://mokun-media.localhost") return false;
    // Place card map (`features/chat/PlacesMap.tsx`): style, tiles, glyphs and
    // sprites of the public OpenFreeMap host — images and fetch only (see below).
    if (lower === MAP_TILE_HOST) return false;
    return !(allowDevServer && /^(https?|wss?):\/\/localhost:1420$/.test(lower));
  });
}

describe("static HTML preview network policy (inherited app CSP)", () => {
  for (const [label, csp, allowDevServer] of [
    ["csp", conf.app.security.csp, false],
    ["devCsp", conf.app.security.devCsp, true]
  ] as const) {
    it(`${label} blocks remote images, styles, fonts, media, frames and fetch`, () => {
      const policy = directives(csp);
      for (const name of [
        "img-src",
        "connect-src",
        "font-src",
        "media-src",
        "style-src",
        "frame-src"
      ]) {
        expect(remoteSources(effective(policy, name), allowDevServer), `${label} ${name}`).toEqual(
          []
        );
      }
      expect(effective(policy, "script-src")).not.toContain("'unsafe-inline'");
    });
  }
});

describe("staged frames (src-tauri/src/mcp_app_view.rs, design_preview.rs)", () => {
  it("frame-src admits only self, the MCP App scheme and the design preview scheme", () => {
    for (const csp of [conf.app.security.csp, conf.app.security.devCsp]) {
      expect(directives(csp).get("frame-src")).toEqual([
        "'self'",
        "mokun-mcp-app:",
        "http://mokun-mcp-app.localhost",
        "mokun-design:",
        "http://mokun-design.localhost"
      ]);
    }
  });
});

describe("Canvas recordings (src-tauri/src/media_stream.rs)", () => {
  it("media-src admits only self and the staged media scheme", () => {
    for (const csp of [conf.app.security.csp, conf.app.security.devCsp]) {
      expect(directives(csp).get("media-src")).toEqual([
        "'self'",
        "mokun-media:",
        "http://mokun-media.localhost"
      ]);
    }
  });
});

describe("place card map (features/chat/PlacesMap.tsx)", () => {
  it("admits the tile host in img-src and connect-src only, and needs no blob worker", () => {
    for (const csp of [conf.app.security.csp, conf.app.security.devCsp]) {
      const policy = directives(csp);
      for (const [name, sources] of policy) {
        const admitted = sources.includes(MAP_TILE_HOST);
        expect(admitted, name).toBe(name === "img-src" || name === "connect-src");
      }
      expect(policy.has("worker-src")).toBe(false);
      expect(effective(policy, "script-src")).toEqual(["'self'"]);
    }
  });
});
