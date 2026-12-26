import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  ensureDesignSystemFonts,
  missingFontFamilies,
  neededFontFamilies,
  stylesheetFontFaces
} from "./design-system-fonts.js";
import { type FontFetch } from "./design-system-font-download.js";
import { designThemeFromCss } from "./design-system-theme.js";

// No staged pack unless a test names one: Inter must go through the fetch path here.
beforeEach(() => {
  vi.stubEnv("MOKUN_DESIGN_PACK_DIR", "");
  vi.stubEnv("MOKUN_RESOURCES", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const TOKENS = `:root{--bg:#fff;--font-display:"Inter", system-ui, sans-serif;--font-body:"Avenir Next", Inter, sans-serif;--font-mono:ui-monospace, monospace}`;

const INTER_CSS = `/* latin */
@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/inter/v20/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}`;

function fakeFetch(log: string[]): FontFetch {
  return async (url) => {
    log.push(url);
    const body = (text: string, status = 200) => ({
      ok: status === 200,
      status,
      text: async () => text,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer
    });
    if (url.startsWith("https://fonts.gstatic.com/")) return body("WOFF2");
    if (url.includes("family=Inter:wght@100..900")) return body(INTER_CSS);
    return body("", 400);
  };
}

function project(): string {
  const root = makeTempDirSync("mokun-design-fonts-");
  mkdirSync(path.join(root, "design-system"), { recursive: true });
  writeFileSync(path.join(root, "design-system", "tokens.css"), TOKENS);
  return root;
}

describe("missingFontFamilies", () => {
  it("names the first family of each stack without a font file", () => {
    expect(missingFontFamilies(TOKENS)).toEqual(["Inter", "Avenir Next"]);
    expect(
      missingFontFamilies(`@font-face{font-family:Inter;src:url(fonts/i.woff2)}${TOKENS}`)
    ).toEqual(["Avenir Next"]);
  });
});

describe("ensureDesignSystemFonts", () => {
  it("fetches a served family once, declares it in tokens.css and caches what is not served", async () => {
    const root = project();
    const cacheDir = makeTempDirSync("mokun-font-cache-");
    const log: string[] = [];
    const result = await ensureDesignSystemFonts(root, { fetch: fakeFetch(log), cacheDir });
    expect(result).toEqual({ added: ["Inter"], unavailable: ["Avenir Next"] });
    const tokens = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    expect(tokens).toContain("src: url(\"fonts/inter-1.woff2\") format('woff2')");
    expect(tokens.endsWith(TOKENS)).toBe(true);
    expect(readdirSync(path.join(root, "design-system", "fonts"))).toEqual(["inter-1.woff2"]);
    expect(designThemeFromCss(tokens)!.fontFaces).toEqual([
      { family: "Inter", src: "fonts/inter-1.woff2", weight: "100 900", style: "normal" }
    ]);
    // Idempotent: nothing left to fetch in this project …
    log.length = 0;
    expect(await ensureDesignSystemFonts(root, { fetch: fakeFetch(log), cacheDir })).toEqual({
      added: [],
      unavailable: ["Avenir Next"]
    });
    // … and a second project is served from the cache, the unserved family not asked again.
    expect(log).toEqual([]);
    const other = project();
    await ensureDesignSystemFonts(other, { fetch: fakeFetch(log), cacheDir });
    expect(log).toEqual([]);
    expect(readdirSync(path.join(other, "design-system", "fonts"))).toEqual(["inter-1.woff2"]);
  });

  it("fails open without network and writes nothing", async () => {
    const root = project();
    const result = await ensureDesignSystemFonts(root, {
      fetch: async () => {
        throw new Error("offline");
      },
      cacheDir: makeTempDirSync("mokun-font-cache-")
    });
    expect(result.added).toEqual([]);
    expect(result.error).toBe("offline");
    expect(readFileSync(path.join(root, "design-system", "tokens.css"), "utf8")).toBe(TOKENS);
  });

  it("never rejects: a write failure becomes an error result", async () => {
    const root = project();
    // A file where the fonts folder belongs makes the font write fail.
    writeFileSync(path.join(root, "design-system", "fonts"), "not a folder");
    const result = await ensureDesignSystemFonts(root, {
      fetch: fakeFetch([]),
      cacheDir: makeTempDirSync("mokun-font-cache-")
    });
    expect(result.added).toEqual([]);
    expect(result.error).toBeTruthy();
    expect(readFileSync(path.join(root, "design-system", "tokens.css"), "utf8")).toBe(TOKENS);
  });

  it("does not recreate a design-system folder removed while the fonts downloaded", async () => {
    const root = project();
    const inner = fakeFetch([]);
    const result = await ensureDesignSystemFonts(root, {
      fetch: async (url, init) => {
        rmSync(path.join(root, "design-system"), { recursive: true, force: true });
        return inner(url, init);
      },
      cacheDir: makeTempDirSync("mokun-font-cache-")
    });
    expect(result.added).toEqual([]);
    expect(existsSync(path.join(root, "design-system"))).toBe(false);
  });

  it("serves the fonts even when the app-wide cache cannot be written", async () => {
    const root = project();
    const blocker = path.join(makeTempDirSync("mokun-font-cache-"), "file");
    writeFileSync(blocker, "x");
    const result = await ensureDesignSystemFonts(root, {
      fetch: fakeFetch([]),
      cacheDir: path.join(blocker, "cache")
    });
    expect(result.added).toEqual(["Inter"]);
    expect(result.error).toBeUndefined();
  });

  it("does not persist an answer it cannot use today (foreign hosts, oversized files)", async () => {
    const tokens = `:root{--font-display:"Foreign Face", sans-serif;--font-body:"Huge Face", sans-serif}`;
    const root = makeTempDirSync("mokun-design-fonts-");
    mkdirSync(path.join(root, "design-system"), { recursive: true });
    writeFileSync(path.join(root, "design-system", "tokens.css"), tokens);
    const cacheDir = makeTempDirSync("mokun-font-cache-");
    const log: string[] = [];
    let bodiesRead = 0;
    const fetchFn: FontFetch = async (url) => {
      log.push(url);
      const css = (host: string) => ({
        ok: true,
        status: 200,
        text: async () => `@font-face{font-family:'X';src:url(${host}/s/x.woff2) format('woff2')}`,
        arrayBuffer: async () => new ArrayBuffer(0)
      });
      if (url.includes("family=Foreign")) return css("https://cdn.example.test");
      if (url.includes("family=Huge")) return css("https://fonts.gstatic.com");
      return {
        ok: true,
        status: 200,
        headers: { get: () => String(5 * 1024 * 1024) },
        text: async () => "",
        arrayBuffer: async () => {
          bodiesRead += 1;
          return new ArrayBuffer(5 * 1024 * 1024);
        }
      };
    };
    const result = await ensureDesignSystemFonts(root, { fetch: fetchFn, cacheDir });
    expect(result).toEqual({ added: [], unavailable: ["Foreign Face", "Huge Face"] });
    // The size is read from the headers: the 5 MB body is never downloaded.
    expect(bodiesRead).toBe(0);
    expect(readdirSync(cacheDir)).toEqual([]);
    // Not asked again on the next page of this run.
    log.length = 0;
    await ensureDesignSystemFonts(root, { fetch: fetchFn, cacheDir });
    expect(log).toEqual([]);
  });

  it("references a family nobody serves as an installed font (src: local), once, with no file", async () => {
    const root = project();
    const cacheDir = makeTempDirSync("mokun-font-cache-");
    await ensureDesignSystemFonts(root, { fetch: fakeFetch([]), cacheDir });
    const tokens = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    // "Avenir Next" is not on Google Fonts: four faces, by full and PostScript names.
    expect(tokens).toContain(
      '@font-face{font-family:"Avenir Next";font-style:normal;font-weight:400;src:local("Avenir Next"),local("Avenir Next Regular"),local("Avenir Next-Regular")}'
    );
    expect(tokens).toContain(
      'font-weight:700;src:local("Avenir Next Bold"),local("Avenir Next-Bold")'
    );
    expect(tokens.match(/font-family:"Avenir Next"/g)).toHaveLength(4);
    expect(tokens).not.toContain('font-family:"Inter";font-style');
    // The font file reader sees no file for it, and a second pass writes nothing more.
    expect(designThemeFromCss(tokens)!.fontFaces!.map((face) => face.family)).toEqual(["Inter"]);
    await ensureDesignSystemFonts(root, { fetch: fakeFetch([]), cacheDir });
    expect(readFileSync(path.join(root, "design-system", "tokens.css"), "utf8")).toBe(tokens);
  });

  it("fetches the metric-compatible counterpart a stack lists and never asks Google for the proprietary family", async () => {
    const stacks = `:root{--font-display:"Calibri", "Carlito", sans-serif;--font-body:"Segoe UI", "Lora", sans-serif}`;
    expect(missingFontFamilies(stacks)).toEqual(["Segoe UI", "Carlito", "Lora"]);
    const root = makeTempDirSync("mokun-design-fonts-");
    mkdirSync(path.join(root, "design-system"), { recursive: true });
    writeFileSync(path.join(root, "design-system", "tokens.css"), stacks);
    const log: string[] = [];
    const served = new Set(["Carlito", "Lora"]);
    const result = await ensureDesignSystemFonts(root, {
      fetch: async (url, init) => {
        log.push(url);
        const family = /family=([^:&]+)/.exec(url)?.[1];
        if (family && served.has(family) && url.includes("wght@100..900")) {
          return fakeFetch([])(url.replace(family, "Inter"), init);
        }
        return fakeFetch([])(url, init);
      },
      cacheDir: makeTempDirSync("mokun-font-cache-")
    });
    expect(result).toEqual({ added: ["Carlito", "Lora"], unavailable: ["Segoe UI"] });
    expect(log.some((url) => url.includes("family=Calibri"))).toBe(false);
    const tokens = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    // Calibri (a counterpart stands in) and Segoe UI (served by nobody) are referenced as installed.
    expect(tokens).toContain(
      'font-family:"Calibri";font-style:normal;font-weight:400;src:local("Calibri")'
    );
    expect(tokens).toContain(
      'font-family:"Segoe UI";font-style:normal;font-weight:400;src:local("Segoe UI")'
    );
    expect(tokens).not.toContain('font-family:"Carlito";font-style');
  });

  it("fetches a stack's later families after the first of every stack", () => {
    const tokens = `:root{--font-display:"A One", "A Two", "A Three", serif;--font-body:"B One", "B Two", sans-serif}`;
    expect(missingFontFamilies(tokens)).toEqual(["A One", "B One", "A Two", "B Two", "A Three"]);
  });

  it("asks for nothing when no stack names a family beyond the generic ones", () => {
    expect(missingFontFamilies(`:root{--font-body:system-ui, sans-serif}`)).toEqual([]);
  });
});

interface FakeFace {
  file: string;
  family: string;
  style: string;
  weight: string;
}

const FAKE_FACES: FakeFace[] = [
  { file: "Inter-var.woff", family: "Inter", style: "normal", weight: "100 900" },
  { file: "Lora-400.woff", family: "Lora", style: "normal", weight: "400" },
  { file: "Lora-700i.woff", family: "Lora", style: "italic", weight: "700" },
  { file: "Unused-400.woff", family: "Unused Face", style: "normal", weight: "400" }
];

/** A pack whose fonts folder holds invented bytes, one distinct payload per file. */
function fakePack(faces: FakeFace[] = FAKE_FACES, index: string | null = null): string {
  const pack = makeTempDirSync("mokun-font-pack-");
  const fonts = path.join(pack, "fonts");
  mkdirSync(fonts);
  for (const face of faces) writeFileSync(path.join(fonts, face.file), `bytes-of-${face.file}`);
  if (index !== null) writeFileSync(path.join(fonts, "index.json"), index);
  else writeFileSync(path.join(fonts, "index.json"), JSON.stringify(faces));
  return pack;
}

const throwingFetch: FontFetch = async () => {
  throw new Error("network must not be used");
};

describe("bundled fonts", () => {
  it("takes a bundled family from the pack with no fetch and declares its real faces", async () => {
    const root = makeTempDirSync("mokun-design-fonts-");
    mkdirSync(path.join(root, "design-system"), { recursive: true });
    const tokens = `:root{--font-display:"lora", serif;--font-body:"Inter", sans-serif}`;
    writeFileSync(path.join(root, "design-system", "tokens.css"), tokens);
    const result = await ensureDesignSystemFonts(root, {
      fetch: throwingFetch,
      cacheDir: makeTempDirSync("mokun-font-cache-"),
      packDir: fakePack()
    });
    expect(result).toEqual({ added: ["Lora", "Inter"], unavailable: [] });
    const css = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    expect(css.endsWith(tokens)).toBe(true);
    expect(designThemeFromCss(css)!.fontFaces).toEqual([
      { family: "Lora", src: "fonts/Lora-400.woff", weight: "400", style: "normal" },
      { family: "Lora", src: "fonts/Lora-700i.woff", weight: "700", style: "italic" },
      { family: "Inter", src: "fonts/Inter-var.woff", weight: "100 900", style: "normal" }
    ]);
    expect(css).toContain('font-family: "Lora";\n  font-style: italic;\n  font-weight: 700;');
    expect(css).toContain("font-weight: 100 900;");
    expect(css).toContain('src: url("fonts/Inter-var.woff") format("woff");');
    // Only the families this system uses, and the bytes untouched.
    const fonts = path.join(root, "design-system", "fonts");
    expect(readdirSync(fonts).sort()).toEqual([
      "Inter-var.woff",
      "Lora-400.woff",
      "Lora-700i.woff"
    ]);
    expect(readFileSync(path.join(fonts, "Lora-700i.woff"), "utf8")).toBe(
      "bytes-of-Lora-700i.woff"
    );
  });

  it("prefers the full Google copy over the pack's file while Google serves the family", async () => {
    const root = project();
    const log: string[] = [];
    const result = await ensureDesignSystemFonts(root, {
      fetch: fakeFetch(log),
      cacheDir: makeTempDirSync("mokun-font-cache-"),
      // The pack ships Inter, but a pack file may be a subset: the served copy wins.
      packDir: fakePack()
    });
    expect(result).toEqual({ added: ["Inter"], unavailable: ["Avenir Next"] });
    expect(log.some((url) => url.includes("family=Inter"))).toBe(true);
    expect(readdirSync(path.join(root, "design-system", "fonts"))).toEqual(["inter-1.woff2"]);
  });

  it("goes to the fetch path for a family outside the pack", async () => {
    const root = project();
    const log: string[] = [];
    const result = await ensureDesignSystemFonts(root, {
      fetch: fakeFetch(log),
      cacheDir: makeTempDirSync("mokun-font-cache-"),
      packDir: fakePack([FAKE_FACES[1]!])
    });
    expect(result.added).toEqual(["Inter"]);
    expect(readdirSync(path.join(root, "design-system", "fonts"))).toEqual(["inter-1.woff2"]);
  });

  it.each([
    ["no index.json", null],
    ["unparsable json", "{not json"],
    ["an index that is not an array", '{"file":"Inter-var.woff"}'],
    [
      "entries with an unsafe file or a bad weight",
      JSON.stringify([
        { file: "../Inter-var.woff", family: "Inter", style: "normal", weight: "400" },
        { file: "Inter-var.woff", family: "Inter", style: "normal", weight: "bold; x" }
      ])
    ]
  ])("falls back to the fetch path with %s", async (_label, index) => {
    const pack = fakePack(FAKE_FACES, index ?? "x");
    if (index === null) rmSync(path.join(pack, "fonts", "index.json"));
    const root = project();
    const log: string[] = [];
    const result = await ensureDesignSystemFonts(root, {
      fetch: fakeFetch(log),
      cacheDir: makeTempDirSync("mokun-font-cache-"),
      packDir: pack
    });
    expect(result.added).toEqual(["Inter"]);
    expect(log.some((url) => url.includes("family=Inter"))).toBe(true);
    expect(readdirSync(path.join(root, "design-system", "fonts"))).toEqual(["inter-1.woff2"]);
  });

  it("falls back for a family whose listed file is missing from the pack", async () => {
    const pack = fakePack();
    rmSync(path.join(pack, "fonts", "Inter-var.woff"));
    const root = project();
    const result = await ensureDesignSystemFonts(root, {
      fetch: fakeFetch([]),
      cacheDir: makeTempDirSync("mokun-font-cache-"),
      packDir: pack
    });
    expect(result.added).toEqual(["Inter"]);
    expect(readdirSync(path.join(root, "design-system", "fonts"))).toEqual(["inter-1.woff2"]);
  });

  it("keeps the family name the index declares, whatever the stack calls it", async () => {
    const pack = fakePack([
      { file: "Sans-500.woff", family: "Noto Sans SC", style: "normal", weight: "500" }
    ]);
    const root = makeTempDirSync("mokun-design-fonts-");
    mkdirSync(path.join(root, "design-system"), { recursive: true });
    writeFileSync(
      path.join(root, "design-system", "tokens.css"),
      `:root{--font-body:"noto sans sc", sans-serif}`
    );
    await ensureDesignSystemFonts(root, { fetch: throwingFetch, packDir: pack });
    const css = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    expect(designThemeFromCss(css)!.fontFaces).toEqual([
      { family: "Noto Sans SC", src: "fonts/Sans-500.woff", weight: "500", style: "normal" }
    ]);
  });

  it("reads the pack named by MOKUN_DESIGN_PACK_DIR when no pack is passed", async () => {
    const pack = fakePack();
    // The staged pack is recognised by its own index.json.
    writeFileSync(path.join(pack, "index.json"), "{}");
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", pack);
    const root = project();
    const result = await ensureDesignSystemFonts(root, {
      fetch: throwingFetch,
      cacheDir: makeTempDirSync("mokun-font-cache-")
    });
    expect(result.added).toEqual(["Inter"]);
    expect(readdirSync(path.join(root, "design-system", "fonts"))).toEqual(["Inter-var.woff"]);
  });
});

describe("stylesheetFontFaces", () => {
  it("names the families a stylesheet leaves without a file, installed-by-name ones included", () => {
    expect(neededFontFamilies(TOKENS)).toEqual(["Inter", "Avenir Next"]);
    expect(neededFontFamilies(`:root{--font-body:Calibri, sans-serif}`)).toEqual(["Calibri"]);
    expect(neededFontFamilies(`:root{--font-body:system-ui, sans-serif}`)).toEqual([]);
  });

  it("returns the fetched family's rules with its file inline, and an installed face for the rest", async () => {
    const { css, complete } = await stylesheetFontFaces(TOKENS, {
      fetch: fakeFetch([]),
      cacheDir: makeTempDirSync("mokun-font-cache-")
    });
    expect(complete).toBe(true);
    expect(css).toContain(
      `url("data:font/woff2;base64,${Buffer.from("WOFF2").toString("base64")}")`
    );
    expect(css).not.toContain("fonts/inter-1.woff2");
    expect(css).toContain(
      '@font-face{font-family:"Avenir Next";font-style:normal;font-weight:400;src:local('
    );
  });

  it("declares nothing for a stylesheet whose families all have files, and asks nobody", async () => {
    const log: string[] = [];
    const own = `@font-face{font-family:Inter;src:url(fonts/i.woff2)}:root{--font-body:Inter, sans-serif}`;
    expect(await stylesheetFontFaces(own, { fetch: fakeFetch(log) })).toEqual({
      css: "",
      complete: true
    });
    expect(log).toEqual([]);
  });

  it("is incomplete while a source failed, and complete once the pack covers the family", async () => {
    const offline: FontFetch = async () => {
      throw new Error("offline");
    };
    const cacheDir = makeTempDirSync("mokun-font-cache-");
    const failed = await stylesheetFontFaces(`:root{--font-body:"Zorbel Sans", serif}`, {
      fetch: offline,
      cacheDir,
      packDir: null
    });
    expect(failed.complete).toBe(false);

    const packDir = makeTempDirSync("mokun-font-pack-");
    mkdirSync(path.join(packDir, "fonts"));
    writeFileSync(path.join(packDir, "fonts", "Zorbel-400.woff2"), "ZORBEL");
    writeFileSync(
      path.join(packDir, "fonts", "index.json"),
      JSON.stringify([
        { file: "Zorbel-400.woff2", family: "Zorbel Sans", style: "normal", weight: 400 }
      ])
    );
    const covered = await stylesheetFontFaces(`:root{--font-body:"Zorbel Sans", serif}`, {
      fetch: offline,
      cacheDir,
      packDir
    });
    expect(covered.complete).toBe(true);
    expect(covered.css).toContain(
      `data:font/woff2;base64,${Buffer.from("ZORBEL").toString("base64")}`
    );
  });
});
