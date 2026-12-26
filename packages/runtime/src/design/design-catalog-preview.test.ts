import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { designCatalogPreview, warmDesignCatalogPreview } from "./design-catalog-preview.js";
import { designSystemSpecimenHtml } from "./design-system-specimen.js";
import { stageDesignPackPreviews } from "./design-pack-previews.js";
import { resetDesignPackCacheForTests } from "./design-pack.js";
import type { FontFetch } from "./design-system-font-download.js";

// No network and no real config dir: Google answers "no such family" to every font a test's system names, unless a test serves it.
beforeEach(() => {
  vi.stubEnv("HOME", makeTempDirSync("design-catalog-home-"));
  vi.stubEnv("USERPROFILE", "");
  vi.stubEnv("MOKUN_DESIGN_PACK_DIR", "");
  vi.stubEnv("MOKUN_RESOURCES", "");
  vi.stubGlobal("fetch", async () => new Response("", { status: 400 }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function stagedPack(): string {
  resetDesignPackCacheForTests();
  const dir = makeTempDirSync("design-catalog-pack-");
  writeFileSync(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { deck: { skill: "design-deck" } },
      templates: [
        {
          id: "pitch",
          outputType: "deck",
          skill: "design-deck",
          title: "Pitch",
          guide: "templates/pitch/GUIDE.md",
          example: "templates/pitch/example.html"
        },
        { id: "bare", outputType: "deck", skill: "design-deck", title: "Bare", guide: "x" }
      ],
      designSystems: [
        { id: "minimal", title: "Minimal", category: "", summary: "Quiet.", swatches: ["#123456"] }
      ]
    })
  );
  const example = path.join(dir, "skills", "design-deck", "templates", "pitch", "example.html");
  mkdirSync(path.dirname(example), { recursive: true });
  writeFileSync(example, "<title>Pitch</title><p>slide</p>");
  const system = path.join(dir, "design-systems", "minimal");
  mkdirSync(system, { recursive: true });
  writeFileSync(path.join(system, "DESIGN.md"), "# Minimal\n");
  writeFileSync(
    path.join(system, "tokens.css"),
    ":root { --bg: #fafafa; --fg: #111111; --accent: #d9480f; --accent-on: #ffffff; --font-display: 'Fraunces', serif; --radius-md: 6px; }"
  );
  return dir;
}

describe("design catalog previews", () => {
  it("renders a template's example page from its folder and caches it", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-config-");
    const raster = vi.fn(async () => Buffer.from("jpeg"));
    const first = await designCatalogPreview(
      { kind: "template", id: "pitch" },
      { packDir, configDir, raster }
    );
    expect(first).toBe(Buffer.from("jpeg").toString("base64"));
    expect(raster).toHaveBeenCalledWith(
      "<title>Pitch</title><p>slide</p>",
      expect.objectContaining({
        baseDir: path.join(packDir, "skills", "design-deck", "templates", "pitch"),
        type: "jpeg"
      })
    );
    await designCatalogPreview({ kind: "template", id: "pitch" }, { packDir, configDir, raster });
    expect(raster).toHaveBeenCalledTimes(1);
  });

  it("draws every picture as a still: reduced motion, and a template's vendor/ mounted from its skill", async () => {
    const packDir = stagedPack();
    const skill = path.join(packDir, "skills", "design-deck");
    const raster = vi.fn(async () => Buffer.from("jpeg"));
    await designCatalogPreview({ kind: "template", id: "pitch" }, { packDir, raster });
    await designCatalogPreview({ kind: "system", id: "minimal" }, { packDir, raster });
    expect(raster).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      expect.objectContaining({
        reducedMotion: true,
        mounts: [{ prefix: "vendor/", dirs: [path.join(skill, "references", "vendor"), skill] }]
      })
    );
    expect(raster).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      expect.objectContaining({ reducedMotion: true })
    );
  });

  it("redraws a template when a script it loads from a mounted vendor/ folder changes", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-vendor-");
    const skill = path.join(packDir, "skills", "design-deck");
    const example = path.join(skill, "templates", "pitch", "example.html");
    writeFileSync(
      example,
      '<script src="vendor/kit.js"></script><script src="vendor/clip/lib/a.js"></script><p>slide</p>'
    );
    mkdirSync(path.join(skill, "references", "vendor"), { recursive: true });
    mkdirSync(path.join(skill, "clip", "lib"), { recursive: true });
    const kit = path.join(skill, "references", "vendor", "kit.js");
    const lib = path.join(skill, "clip", "lib", "a.js");
    writeFileSync(kit, "window.kit = 1");
    writeFileSync(lib, "window.lib = 1");
    const raster = vi.fn(async () => Buffer.from("jpeg"));
    const ask = () =>
      designCatalogPreview({ kind: "template", id: "pitch" }, { packDir, configDir, raster });
    await ask();
    await ask();
    expect(raster).toHaveBeenCalledTimes(1);

    writeFileSync(kit, "window.kit = 2");
    await ask();
    expect(raster).toHaveBeenCalledTimes(2);

    writeFileSync(lib, "window.lib = 2");
    await ask();
    expect(raster).toHaveBeenCalledTimes(3);
  });

  it("keeps a picture across a reinstall: new mtimes and a new pack index change nothing", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-reinstall-");
    const raster = vi.fn(async () => Buffer.from("jpeg"));
    const ask = async () => {
      await designCatalogPreview({ kind: "template", id: "pitch" }, { packDir, configDir, raster });
      await designCatalogPreview({ kind: "system", id: "minimal" }, { packDir, configDir, raster });
    };
    await ask();
    expect(raster).toHaveBeenCalledTimes(2);

    const later = new Date(Date.now() + 3_600_000);
    for (const file of [
      path.join(packDir, "skills", "design-deck", "templates", "pitch", "example.html"),
      path.join(packDir, "design-systems", "minimal", "tokens.css"),
      path.join(packDir, "design-systems", "minimal", "DESIGN.md")
    ]) {
      utimesSync(file, later, later);
    }
    // Another template joins the pack: the catalog's digest moves, these two do not.
    const index = JSON.parse(readFileSync(path.join(packDir, "index.json"), "utf8"));
    index.templates.push({ id: "extra", outputType: "deck", skill: "design-deck", title: "Extra" });
    writeFileSync(path.join(packDir, "index.json"), JSON.stringify(index));
    resetDesignPackCacheForTests();
    await ask();
    expect(raster).toHaveBeenCalledTimes(2);
  });

  it("redraws exactly what changed: the page, a file it loads, a system's tokens", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-change-");
    const raster = vi.fn(async () => Buffer.from("jpeg"));
    const example = path.join(
      packDir,
      "skills",
      "design-deck",
      "templates",
      "pitch",
      "example.html"
    );
    writeFileSync(example, '<link rel="stylesheet" href="assets/styles.css"><p>slide</p>');
    mkdirSync(path.join(path.dirname(example), "assets"));
    const sheet = path.join(path.dirname(example), "assets", "styles.css");
    writeFileSync(sheet, "p { color: red }");
    const template = () =>
      designCatalogPreview({ kind: "template", id: "pitch" }, { packDir, configDir, raster });
    const system = () =>
      designCatalogPreview({ kind: "system", id: "minimal" }, { packDir, configDir, raster });
    await template();
    await system();
    expect(raster).toHaveBeenCalledTimes(2);

    writeFileSync(sheet, "p { color: blue }");
    await template();
    await system();
    expect(raster).toHaveBeenCalledTimes(3);

    writeFileSync(example, '<link rel="stylesheet" href="assets/styles.css"><p>slide two</p>');
    await template();
    expect(raster).toHaveBeenCalledTimes(4);

    writeFileSync(
      path.join(packDir, "design-systems", "minimal", "tokens.css"),
      ":root { --bg: #fafafa; --fg: #111111; --accent: #0b7285; --accent-on: #ffffff; }"
    );
    await template();
    await system();
    expect(raster).toHaveBeenCalledTimes(5);
  });

  it("answers from the pictures a pack ships, by the same key, and draws nothing", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-shipped-");
    const drawn = vi.fn(async () => Buffer.from("drawn"));
    const staged = await stageDesignPackPreviews({
      packDir,
      cacheDir: makeTempDirSync("design-catalog-stage-"),
      locales: ["en", "de"],
      parallel: 2,
      raster: drawn
    });
    expect(staged).toEqual({ shipped: 3, missing: 0 }); // pitch + minimal in en and de
    expect(drawn).toHaveBeenCalledTimes(3);

    const raster = vi.fn(async () => Buffer.from("again"));
    const options = { packDir, configDir, raster };
    expect(await designCatalogPreview({ kind: "template", id: "pitch" }, options)).toBe(
      Buffer.from("drawn").toString("base64")
    );
    expect(
      await designCatalogPreview({ kind: "system", id: "minimal", locale: "de" }, options)
    ).toBe(Buffer.from("drawn").toString("base64"));
    expect(raster).not.toHaveBeenCalled();

    // A locale the pack did not ship is drawn here; a changed page misses the shipped one.
    await designCatalogPreview({ kind: "system", id: "minimal", locale: "ja" }, options);
    writeFileSync(
      path.join(packDir, "skills", "design-deck", "templates", "pitch", "example.html"),
      "<p>edited</p>"
    );
    await designCatalogPreview({ kind: "template", id: "pitch" }, options);
    expect(raster).toHaveBeenCalledTimes(2);
  });

  it("ships nothing and stops at the first picture when nothing can be drawn", async () => {
    const packDir = stagedPack();
    const raster = vi.fn(async () => null);
    const staged = await stageDesignPackPreviews({
      packDir,
      cacheDir: makeTempDirSync("design-catalog-nochrome-"),
      locales: ["en", "de", "fr"],
      parallel: 4,
      raster
    });
    expect(staged).toEqual({ shipped: 0, missing: 4 });
    expect(raster).toHaveBeenCalledTimes(1);
  });

  it("draws one card once when it is asked twice at the same time, and warms without throwing", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-inflight-");
    const raster = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return Buffer.from("jpeg");
    });
    const options = { packDir, configDir, raster };
    const both = await Promise.all([
      designCatalogPreview({ kind: "system", id: "minimal" }, options),
      designCatalogPreview({ kind: "system", id: "minimal" }, options)
    ]);
    expect(both[0]).toBe(both[1]);
    expect(raster).toHaveBeenCalledTimes(1);

    expect(await warmDesignCatalogPreview({ kind: "system", id: "minimal" }, options)).toBe(true);
    expect(raster).toHaveBeenCalledTimes(1);
    expect(
      await warmDesignCatalogPreview(
        { kind: "system", id: "minimal", locale: "fr" },
        { ...options, raster: async () => Promise.reject(new Error("no chromium")) }
      )
    ).toBe(false);
  });

  it("answers null for unknown ids, templates without an example and without Chromium", async () => {
    const packDir = stagedPack();
    const raster = vi.fn(async () => null);
    expect(
      await designCatalogPreview({ kind: "template", id: "nope" }, { packDir, raster })
    ).toBeNull();
    expect(
      await designCatalogPreview({ kind: "template", id: "bare" }, { packDir, raster })
    ).toBeNull();
    expect(
      await designCatalogPreview({ kind: "system", id: "../etc" }, { packDir, raster })
    ).toBeNull();
    expect(
      await designCatalogPreview({ kind: "system", id: "minimal" }, { packDir, raster })
    ).toBeNull();
  });

  it("draws a system's specimen from its tokens: display font, palette, a button", async () => {
    const packDir = stagedPack();
    let html = "";
    const raster = vi.fn(async (page: string) => {
      html = page;
      return Buffer.from("jpeg");
    });
    await designCatalogPreview({ kind: "system", id: "minimal" }, { packDir, raster });
    expect(html).toContain("<h1>Minimal</h1>");
    expect(html).toContain("font-family: 'Fraunces', serif");
    expect(html).toContain("background:#d9480f");
    expect(html).toContain("--accent: #d9480f"); // the system's own stylesheet rides along
    expect(html).toMatch(/\.button \{[^}]*background: #d9480f;\s*color: #ffffff/);
    expect(html).toContain('<div class="button">Get started →</div>');
  });

  it("words the specimen's button in the client's language, one cached card each", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-locale-");
    const pages: string[] = [];
    const raster = vi.fn(async (page: string) => {
      pages.push(page);
      return Buffer.from("jpeg");
    });
    await designCatalogPreview(
      { kind: "system", id: "minimal", locale: "de-AT" },
      { packDir, configDir, raster }
    );
    await designCatalogPreview(
      { kind: "system", id: "minimal", locale: "ja" },
      { packDir, configDir, raster }
    );
    await designCatalogPreview(
      { kind: "system", id: "minimal", locale: "de" },
      { packDir, configDir, raster }
    );
    expect(raster).toHaveBeenCalledTimes(2);
    expect(pages[0]).toContain('<div class="button">Loslegen →</div>');
    expect(pages[1]).toContain('<div class="button">はじめる →</div>');
  });

  it("draws a library system and keeps hostile token values out of the page", async () => {
    const configDir = makeTempDirSync("design-catalog-library-");
    const entry = path.join(configDir, "design-systems", "acme");
    mkdirSync(path.join(entry, "design-system"), { recursive: true });
    writeFileSync(
      path.join(entry, "system.json"),
      JSON.stringify({ title: "Acme <b>", swatches: ["#00ff00"], importedAt: 1 })
    );
    writeFileSync(path.join(entry, "DESIGN.md"), "# Acme");
    writeFileSync(
      path.join(entry, "design-system", "tokens.css"),
      ':root { --accent: red;"><script>x</script>; --fg: #222222; }'
    );
    let html = "";
    await designCatalogPreview(
      { kind: "system", id: "acme" },
      {
        packDir: null,
        configDir,
        raster: async (page) => {
          html = page;
          return Buffer.from("jpeg");
        }
      }
    );
    expect(html).toContain("<h1>Acme &lt;b&gt;</h1>");
    expect(html).toContain("background:#00ff00");
    // Token values reach rules only when they cannot close them.
    expect(html).not.toMatch(/(?:background|color): [^;\n]*[<">]/);
    expect(
      designSystemSpecimenHtml({
        system: { title: "T", summary: "", swatches: [] },
        palette: {},
        fonts: {}
      })
    ).toContain("background: #ffffff");
  });
});

describe("a template drawn in a design system", () => {
  const LINK = '<link rel="stylesheet" href="design-system/tokens.css">';

  it("links the system's stylesheet, serves its folder as design-system/ and caches per system", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-in-system-");
    const calls: Array<{ html: string; mounts: unknown }> = [];
    const raster = vi.fn(async (html: string, options: { mounts?: unknown }) => {
      calls.push({ html, mounts: options.mounts });
      return Buffer.from("jpeg");
    });
    const ask = (system?: string) =>
      designCatalogPreview(
        { kind: "template", id: "pitch", ...(system ? { system } : {}) },
        { packDir, configDir, raster }
      );

    await ask();
    await ask("minimal");
    await ask("minimal");
    expect(raster).toHaveBeenCalledTimes(2);
    expect(calls[0]!.html).not.toContain("design-system/");
    expect(calls[1]!.html).toContain(LINK);
    expect(calls[1]!.mounts).toContainEqual({
      prefix: "design-system/",
      dirs: [path.join(packDir, "design-systems", "minimal")]
    });
    // The plain tile is still its own picture.
    await ask();
    expect(raster).toHaveBeenCalledTimes(2);
  });

  it("redraws when the system's stylesheet changes and ignores a system it cannot find", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-in-system-key-");
    const raster = vi.fn(async () => Buffer.from("jpeg"));
    const ask = (system: string) =>
      designCatalogPreview(
        { kind: "template", id: "pitch", system },
        { packDir, configDir, raster }
      );
    await ask("minimal");
    writeFileSync(
      path.join(packDir, "design-systems", "minimal", "tokens.css"),
      ":root { --bg: #fafafa; --accent: #0b7285; }"
    );
    await ask("minimal");
    expect(raster).toHaveBeenCalledTimes(2);

    let html = "";
    const plain = vi.fn(async (page: string) => {
      html = page;
      return Buffer.from("jpeg");
    });
    for (const system of ["ghost", "../etc", "bare"]) {
      await designCatalogPreview(
        { kind: "template", id: "pitch", system },
        { packDir, configDir: makeTempDirSync("design-catalog-ghost-"), raster: plain }
      );
      expect(html).toBe("<title>Pitch</title><p>slide</p>");
    }
  });

  it("draws a template in a library system", async () => {
    const packDir = stagedPack();
    const configDir = makeTempDirSync("design-catalog-in-library-");
    const entry = path.join(configDir, "design-systems", "acme");
    mkdirSync(path.join(entry, "design-system"), { recursive: true });
    writeFileSync(
      path.join(entry, "system.json"),
      JSON.stringify({ title: "Acme", swatches: [], importedAt: 1 })
    );
    writeFileSync(path.join(entry, "DESIGN.md"), "# Acme");
    writeFileSync(path.join(entry, "design-system", "tokens.css"), ":root { --accent: #00aa55; }");
    let seen: { html: string; mounts: unknown } | null = null;
    await designCatalogPreview(
      { kind: "template", id: "pitch", system: "acme" },
      {
        packDir,
        configDir,
        raster: async (html, options) => {
          seen = { html, mounts: options.mounts };
          return Buffer.from("jpeg");
        }
      }
    );
    expect(seen!.html).toContain(LINK);
    expect(seen!.mounts).toContainEqual({
      prefix: "design-system/",
      dirs: [path.join(entry, "design-system")]
    });
  });
});

describe("a system specimen's fonts", () => {
  const FONT_BYTES = "WOFF2-ZORBEL";
  const ZORBEL_CSS = `@font-face {
  font-family: 'Zorbel Sans';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/zorbelsans/v1/zorbel.woff2) format('woff2');
}`;

  function packWithStack(stack: string, mono = '"Fira Code", monospace'): string {
    const packDir = stagedPack();
    writeFileSync(
      path.join(packDir, "design-systems", "minimal", "tokens.css"),
      `:root { --bg: #fafafa; --fg: #111111; --font-display: ${stack}; --font-body: system-ui, sans-serif; --font-mono: ${mono}; }`
    );
    return packDir;
  }

  const serving =
    (log: string[]): FontFetch =>
    async (url) => {
      log.push(url);
      const body = (text: string, status = 200) => ({
        ok: status === 200,
        status,
        text: async () => text,
        arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer
      });
      if (url.startsWith("https://fonts.gstatic.com/")) return body(FONT_BYTES);
      if (url.includes("family=Zorbel+Sans:wght@100..900")) return body(ZORBEL_CSS);
      return body("", 400);
    };

  async function specimen(packDir: string, configDir: string, fontFetch: FontFetch) {
    const pages: string[] = [];
    const raster = vi.fn(async (page: string) => {
      pages.push(page);
      return Buffer.from("jpeg");
    });
    await designCatalogPreview(
      { kind: "system", id: "minimal" },
      { packDir, configDir, raster, fontFetch }
    );
    return { pages, raster };
  }

  it("keeps a double-quoted font stack as the system wrote it", async () => {
    const packDir = packWithStack(`"Zorbel Sans", "Times New Roman", serif`);
    const { pages } = await specimen(
      packDir,
      makeTempDirSync("design-specimen-quoted-"),
      serving([])
    );
    expect(pages[0]).toContain(
      'h1 { margin: 0; font-family: "Zorbel Sans", "Times New Roman", serif;'
    );
    expect(pages[0]).toContain('.type .mono { font-family: "Fira Code", monospace;');
  });

  it("loads the families a stylesheet names without a file, inline, so the card needs no folder", async () => {
    const packDir = packWithStack(`"Zorbel Sans", serif`);
    const { pages } = await specimen(
      packDir,
      makeTempDirSync("design-specimen-inline-"),
      serving([])
    );
    const data = Buffer.from(FONT_BYTES).toString("base64");
    expect(pages[0]).toContain(`url("data:font/woff2;base64,${data}")`);
    expect(pages[0]).toContain("font-family: 'Zorbel Sans'");
    expect(pages[0]).not.toContain('url("fonts/');
  });

  it("answers from the pack's bundled file when the network is out, and keeps that picture", async () => {
    const packDir = packWithStack(`"Zorbel Sans", serif`, "ui-monospace, monospace");
    mkdirSync(path.join(packDir, "fonts"));
    writeFileSync(path.join(packDir, "fonts", "ZorbelSans-400.woff2"), FONT_BYTES);
    writeFileSync(
      path.join(packDir, "fonts", "index.json"),
      JSON.stringify([
        { file: "ZorbelSans-400.woff2", family: "Zorbel Sans", style: "normal", weight: 400 }
      ])
    );
    const configDir = makeTempDirSync("design-specimen-bundled-");
    const offline: FontFetch = async () => Promise.reject(new TypeError("offline"));
    const first = await specimen(packDir, configDir, offline);
    expect(first.pages[0]).toContain(
      `data:font/woff2;base64,${Buffer.from(FONT_BYTES).toString("base64")}`
    );
    const second = await specimen(packDir, configDir, offline);
    expect(second.raster).not.toHaveBeenCalled();
  });

  it("shows but does not keep a card drawn while a font source failed", async () => {
    const packDir = packWithStack(`"Zorbel Sans", serif`);
    const configDir = makeTempDirSync("design-specimen-offline-");
    const offline: FontFetch = async () => Promise.reject(new TypeError("offline"));
    expect((await specimen(packDir, configDir, offline)).raster).toHaveBeenCalledTimes(1);
    // Online again: the same card is drawn once more, with its font, and is kept from then on.
    const online = await specimen(packDir, configDir, serving([]));
    expect(online.raster).toHaveBeenCalledTimes(1);
    expect(online.pages[0]).toContain("data:font/woff2;base64,");
    expect((await specimen(packDir, configDir, serving([]))).raster).not.toHaveBeenCalled();
  });

  it("draws a card with a font file of its own from its folder, fetching nothing", async () => {
    const configDir = makeTempDirSync("design-specimen-library-");
    const entry = path.join(configDir, "design-systems", "acme");
    mkdirSync(path.join(entry, "design-system", "fonts"), { recursive: true });
    writeFileSync(path.join(entry, "system.json"), JSON.stringify({ title: "Acme", swatches: [] }));
    writeFileSync(path.join(entry, "DESIGN.md"), "# Acme");
    writeFileSync(path.join(entry, "design-system", "fonts", "zorbel.woff2"), FONT_BYTES);
    writeFileSync(
      path.join(entry, "design-system", "tokens.css"),
      `@font-face { font-family: "Zorbel Sans"; src: url(fonts/zorbel.woff2) format("woff2"); }
:root { --fg: #222222; --font-display: "Zorbel Sans", serif; --font-body: "Zorbel Sans", serif; }`
    );
    const log: string[] = [];
    const pages: string[] = [];
    const raster = vi.fn(async (page: string, options: { baseDir: string }) => {
      pages.push(page);
      expect(options.baseDir).toBe(path.join(entry, "design-system"));
      return Buffer.from("jpeg");
    });
    await designCatalogPreview(
      { kind: "system", id: "acme" },
      { packDir: null, configDir, raster, fontFetch: serving(log) }
    );
    expect(log).toEqual([]);
    expect(pages[0]).toContain('h1 { margin: 0; font-family: "Zorbel Sans", serif;');
    expect(pages[0]).toContain("url(fonts/zorbel.woff2)");
  });
});
