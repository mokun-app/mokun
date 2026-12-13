/**
 * Website capture on the real Chromium against an invented site served from
 * loopback: what is measured, the draft folder layout, the allow-list, and
 * the cleanup when a write fails.
 */

import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { disposeAllWarmBrowsers } from "../tools/browser-verify/warm-session.js";
import { refuse } from "./design-error.js";
import { prepareDesignSystemSetup } from "./design-sources-setup.js";
import { fetchDesignSource } from "./design-sources.js";
import { captureWebsite, type WebsiteExtraction } from "./design-website-capture.js";
import type { WebsiteGuard } from "./design-website-fetch.js";

const hooks = vi.hoisted(() => ({ failWriteOf: "" }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    writeFileSync: ((file: string, ...rest: unknown[]) => {
      if (hooks.failWriteOf && String(file).endsWith(hooks.failWriteOf)) {
        throw new Error("disk full");
      }
      return (actual.writeFileSync as (...args: unknown[]) => void)(file, ...rest);
    }) as typeof actual.writeFileSync
  };
});

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32" viewBox="0 0 120 32"><circle cx="16" cy="16" r="12" fill="#c2410c"/><text x="34" y="22" font-size="16">Lumen</text></svg>';
const SCRIPTED_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><script>window.__x = 1</script><rect width="40" height="40"/></svg>';

const SITE_CSS = `
:root { --brand: #c2410c; --paper: #faf6ef; --ink: #2b2118; --radius: 14px; }
@media (prefers-color-scheme: dark) { :root { --paper: #1b1612; --ink: #f3e9dc; } }
body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.6 Georgia, serif; }
header { display: flex; align-items: center; gap: 16px; padding: 16px 32px; border-bottom: 1px solid #e6dccb; }
h1 { font: 700 48px/1.1 "Fraunces", Georgia, serif; margin: 32px; }
p { margin: 0 32px 16px; }
a.cta { display: inline-block; margin: 0 32px; padding: 12px 24px; background: var(--brand); color: #fff; border-radius: 999px; text-decoration: none; }
a.plain { color: #1d4ed8; }
`;

const HOME = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Lumen Tea Co.</title>
<meta name="description" content="Small-batch tea, steeped slowly.">
<meta name="theme-color" content="#c2410c">
<meta property="og:image" content="/social.png">
<link rel="icon" href="/favicon.png" sizes="32x32">
<link rel="stylesheet" href="/site.css">
<link rel="stylesheet" href="__OTHER__/shared.css">
<script src="__OTHER__/tracker.js"></script>
</head><body>
<header><a href="/" aria-label="home">${LOGO_SVG}</a><nav><a class="plain" href="/shop">Shop</a></nav>
<span id="scripted">${SCRIPTED_SVG}</span></header>
<h1>Tea, steeped slowly</h1>
<p>Lumen blends small batches of tea and ships them in paper tins.</p>
<a class="cta" href="/shop">Browse the shop</a>
</body></html>`;

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

describe.skipIf(!chromiumAvailable())("website capture (Chromium)", () => {
  let site: Server;
  let other: Server;
  let origin = "";
  let otherHits: string[] = [];
  let guard: WebsiteGuard;
  let broken = false;

  beforeAll(async () => {
    other = createServer((request, response) => {
      otherHits.push(request.url ?? "");
      response.setHeader("content-type", "text/css");
      response.end("body { outline: 9px solid red; }");
    });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const otherOrigin = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    site = createServer((request, response) => {
      const url = request.url ?? "";
      if (broken) {
        response.statusCode = 503;
        response.end("down");
      } else if (url === "/") {
        response.setHeader("content-type", "text/html; charset=utf-8");
        response.end(HOME.replaceAll("__OTHER__", otherOrigin));
      } else if (url === "/site.css") {
        response.setHeader("content-type", "text/css");
        response.end(SITE_CSS);
      } else if (url === "/favicon.png" || url === "/social.png") {
        response.setHeader("content-type", "image/png");
        response.end(PNG_1X1);
      } else {
        response.statusCode = 404;
        response.end("missing");
      }
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
    guard = {
      admit: async (url) => (url.hostname === "127.0.0.1" ? null : refuse("url_refused"))
    };
  });

  afterAll(async () => {
    await Promise.all([site, other].map((s) => new Promise((r) => s.close(() => r(null)))));
    await disposeAllWarmBrowsers();
  });

  beforeEach(() => {
    otherHits = [];
    broken = false;
    hooks.failWriteOf = "";
  });

  it("captures the page into a draft folder with measured values", async () => {
    const root = makeTempDirSync("mokun-web-capture-");
    const result = await captureWebsite(`${origin}/#top`, { root, guard });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const dir = result.draft.path;

    expect(readdirSync(root)).toEqual([result.draft.slug]);
    expect(readdirSync(dir).sort()).toEqual(
      [
        ".mokun-design-source.json",
        "SOURCE.md",
        "assets",
        "desktop.png",
        "extracted.json",
        "phone.png",
        "styles"
      ].sort()
    );
    for (const shot of ["desktop.png", "phone.png"]) {
      expect(readFileSync(path.join(dir, shot)).subarray(1, 4).toString()).toBe("PNG");
    }
    expect(readdirSync(path.join(dir, "styles"))).toEqual(["01-site.css"]);
    expect(readFileSync(path.join(dir, "styles", "01-site.css"), "utf8")).toContain(
      "--brand: #c2410c"
    );

    const extracted = JSON.parse(
      readFileSync(path.join(dir, "extracted.json"), "utf8")
    ) as WebsiteExtraction;
    expect(extracted).toMatchObject({
      title: "Lumen Tea Co.",
      lang: "en",
      themeColor: "#c2410c",
      page: { background: "#faf6ef", backgroundSource: "body", text: "#2b2118" }
    });
    expect(extracted.url).toBe(`${origin}/`);
    expect(extracted.roles.button).toMatchObject({
      backgroundColor: "#c2410c",
      color: "#ffffff",
      borderRadius: "999px"
    });
    expect(extracted.roles.link!.color).toBe("#1d4ed8");
    expect(extracted.roles.h1).toMatchObject({ fontSize: "48px", fontWeight: "700" });
    expect(extracted.roles.h1!.fontFamily).toContain("Fraunces");
    expect(extracted.palette.backgrounds[0]!.value).toBe("#faf6ef");
    expect(extracted.palette.accents.map((entry) => entry.value)).toContain("#c2410c");
    expect(extracted.typography.families.map((entry) => entry.value)).toContain("Georgia");
    expect(extracted.radii.map((entry) => entry.value)).toContain("999px");
    expect(extracted.spacing.baseUnitGuess).toBe(8);
    expect(extracted.customProperties.light["--brand"]).toBe("#c2410c");
    expect(extracted.customProperties.light["--radius"]).toBe("14px");
    expect(extracted.customProperties.dark).toMatchObject({
      "--paper": "#1b1612",
      "--ink": "#f3e9dc"
    });

    // The linked logo comes first; the scripted vector is left out; icon and social image follow.
    expect(extracted.logoCandidates.map((logo) => [logo.from, logo.file])).toEqual([
      ["header", "assets/logo-01.svg"],
      ["icon", "assets/logo-02.png"],
      ["social-image", "assets/logo-03.png"]
    ]);
    expect(extracted.logoCandidates[0]!.linksHome).toBe(true);
    expect(readFileSync(path.join(dir, "assets", "logo-01.svg"), "utf8")).toContain("Lumen");
    expect(readdirSync(path.join(dir, "assets"))).toHaveLength(3);

    const note = readFileSync(path.join(dir, "SOURCE.md"), "utf8");
    expect(note).toContain(`# Website source: ${origin}/`);
    expect(note).toContain(result.draft.capturedAt);
    expect(note).toContain("Stylesheets, fonts and images from other hosts were not downloaded");
  });

  it("loads nothing from another host over plain http, and tells which requests it blocked", async () => {
    const root = makeTempDirSync("mokun-web-capture-");
    const result = await captureWebsite(`${origin}/`, { root, guard });
    expect(result.ok).toBe(true);
    expect(otherHits).toEqual([]);
    if (!result.ok) return;
    const note = readFileSync(path.join(result.draft.path, "SOURCE.md"), "utf8");
    expect(note).toContain("## Requests the capture blocked");
    expect(note).toContain("127.0.0.1:");
    const extracted = JSON.parse(
      readFileSync(path.join(result.draft.path, "extracted.json"), "utf8")
    ) as WebsiteExtraction;
    expect(extracted.notes.join("\n")).toContain("1 stylesheet(s) from other hosts");
  });

  it("replaces an earlier capture of the same address", async () => {
    const root = makeTempDirSync("mokun-web-capture-");
    const first = await captureWebsite(`${origin}/`, { root, guard });
    const second = await captureWebsite(`${origin}/`, { root, guard });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.draft.path).toBe(first.draft.path);
    expect(readdirSync(root)).toEqual([first.draft.slug]);
    expect(statSync(path.join(second.draft.path, "desktop.png")).size).toBeGreaterThan(0);
  });

  it("answers capture_failed for a site that is down, leaving nothing behind", async () => {
    const root = makeTempDirSync("mokun-web-capture-");
    broken = true;
    const result = await captureWebsite(`${origin}/`, { root, guard });
    expect(result).toMatchObject({ ok: false, code: "capture_failed" });
    expect(readdirSync(root)).toEqual([]);
  });

  it("removes its staging folder and keeps the old draft when a write fails", async () => {
    const root = makeTempDirSync("mokun-web-capture-");
    const first = await captureWebsite(`${origin}/`, { root, guard });
    expect(first.ok).toBe(true);
    hooks.failWriteOf = "SOURCE.md";
    const failed = await captureWebsite(`${origin}/`, { root, guard });
    expect(failed).toMatchObject({ ok: false, code: "capture_failed" });
    if (first.ok) {
      expect(readdirSync(root)).toEqual([first.draft.slug]);
      expect(existsSync(path.join(first.draft.path, "SOURCE.md"))).toBe(true);
    }
  });

  it("refuses an address the guard does not admit before any request", async () => {
    const root = makeTempDirSync("mokun-web-capture-");
    const result = await captureWebsite("http://10.0.0.8/", { root, guard });
    expect(result).toMatchObject({ ok: false, code: "url_refused" });
    expect(readdirSync(root)).toEqual([]);
  });

  describe("setup paths", () => {
    it("prepareDesignSystemSetup adds the capture as a read-only path with screenshots and a brief line", async () => {
      const configDir = makeTempDirSync("mokun-web-setup-");
      const result = await prepareDesignSystemSetup(
        {
          name: "Lumen",
          urls: [`${origin}/`, "https://10.0.0.8/", "not a url"]
        },
        { configDir, guard }
      );
      expect(result.success).toBe(true);
      expect(result.readOnlyPaths).toHaveLength(1);
      expect(result.readOnlyPaths[0]).toContain(path.join("design-sources", "web"));
      expect(result.files.map((file) => path.basename(file)).sort()).toEqual([
        expect.stringMatching(/-desktop\.png$/),
        expect.stringMatching(/-phone\.png$/)
      ]);
      for (const file of result.files) expect(existsSync(file)).toBe(true);
      expect(result.brief).toContain(`Website ${origin}/`);
      expect(result.brief).toContain("SOURCE.md");
      expect(result.warnings).toHaveLength(2);
      expect(result.warnings.join("\n")).toContain("not a url");
    });

    it("fetchDesignSource routes a non-GitHub address to the capture and keeps GitHub strict", async () => {
      const configDir = makeTempDirSync("mokun-web-fetch-");
      const fetched = await fetchDesignSource(`${origin}/`, { configDir, guard });
      expect(fetched.ok).toBe(true);
      if (fetched.ok) {
        expect(fetched.source).toMatchObject({ kind: "website", ref: "", dir: "" });
        expect(existsSync(path.join(fetched.source.path, "extracted.json"))).toBe(true);
      }
      expect(await fetchDesignSource("https://github.com/acme", { configDir })).toMatchObject({
        ok: false,
        code: "github_url_invalid"
      });
      expect(await fetchDesignSource("http://brand.example/", { configDir })).toMatchObject({
        ok: false,
        code: "url_invalid"
      });
    });
  });
});
