import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { contrastOn } from "./design-on-roles.js";
import { writeProjectDesignSystem } from "./design-pack-system-write.js";
import {
  designProjectSummaryLine,
  normalizeDesignProjectFact
} from "../tools/artifact/design-project.js";
import { opaqueHexColor } from "./design-system-compose.js";
import {
  readDesignSystem,
  writeDesignSystem,
  type DesignSystemImportLayout
} from "./design-system-import.js";
import { renderDesignTokens } from "./design-system-tokens-markdown.js";
import { MAX_DESIGN_SYSTEM_LATIN_CHARS } from "./project-design-system.js";

const TOKENS = {
  name: "Acme",
  version: 1,
  color: {
    themes: [
      { id: "light", name: "Light" },
      { id: "dark", name: "Dark" }
    ],
    tokens: [
      {
        name: "surface-100",
        value: { light: "#fbf7f1", dark: "#1d1a17" },
        usage: "Page background."
      },
      { name: "accent", value: "#d9480f", usage: "Primary | action." }
    ]
  },
  type: {
    fonts: [{ family: "Acme Sans", file: "fonts/AcmeSans.woff2", weight: "400" }],
    families: { sans: '"Acme Sans", system-ui, sans-serif' },
    groups: [
      {
        name: "Text",
        family: "sans",
        styles: [{ name: "body", fontSize: "15px", lineHeight: "22px", fontWeight: 400 }]
      }
    ]
  },
  spacing: { tokens: [{ name: "space-4", value: "16px", usage: "Card padding." }] },
  radius: { tokens: [{ name: "radius-md", value: "8px", usage: "Buttons." }] }
};

const INDEX = {
  v: 3,
  layout: "files",
  createdOnFiles: { v: 1, at: "2026-09-14T18:20:00Z" },
  title: "Acme",
  docs: { readme: "project/README.md", sections: [] }
};

type ImportSummary = {
  title: string;
  layout: DesignSystemImportLayout;
  files: number;
  tokens: number;
};

/** Read + write into a project root, the way applying a library system ends up on disk. */
async function importDesignSystem(
  source: string,
  root: string
): Promise<{ ok: true; imported: ImportSummary } | { ok: false; error: string }> {
  const read = await readDesignSystem(source);
  if (!read.ok) return read;
  writeDesignSystem(read.system, root);
  const { title, layout, files, tokens } = read.system;
  return { ok: true, imported: { title, layout, files: files.size, tokens } };
}

function project(): string {
  return path.join(makeTempDirSync("design-import-project-"), "acme");
}

function writeZip(files: Record<string, string | Uint8Array>): string {
  const file = path.join(makeTempDirSync("design-import-src-"), "Acme design system.zip");
  writeFileSync(
    file,
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, body]) => [
          name,
          typeof body === "string" ? strToU8(body) : body
        ])
      )
    )
  );
  return file;
}

function writeTree(files: Record<string, string>): string {
  const root = makeTempDirSync("design-import-dir-");
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), body);
  }
  return root;
}

describe("importDesignSystem", () => {
  it("reads a design-system.json system from a download that wraps it in other files", async () => {
    const source = writeZip({
      "Acme/index.html": "<html></html>",
      "Acme/SKILL.md": "# runtime skill",
      "Acme/project/design-system.json": JSON.stringify(INDEX),
      "Acme/project/README.md":
        "Warm, quiet, paper-like.\n\nUse `accent` for one action per screen.",
      "Acme/project/tokens.json": JSON.stringify(TOKENS),
      "Acme/project/fonts/AcmeSans.woff2": new Uint8Array([1, 2, 3]),
      "Acme/project/components/Button/README.md": "Buttons start actions.",
      "Acme/project/components/Button/preview.html": "<button>Go</button>",
      "Acme/project/.DS_Store": "junk",
      "__MACOSX/Acme/._README.md": "junk"
    });
    const root = project();
    const result = await importDesignSystem(source, root);
    expect(result).toEqual({
      ok: true,
      imported: { title: "Acme", layout: "files", files: 6, tokens: 5 }
    });
    const design = readFileSync(path.join(root, "DESIGN.md"), "utf8");
    expect(design.startsWith("# Acme\n\nWarm, quiet, paper-like.")).toBe(true);
    expect(design).toContain("| `surface-100` | #fbf7f1 | #1d1a17 | Page background. |");
    // A plain value belongs to the first theme; a pipe inside a cell stays one cell.
    expect(design).toContain("| `accent` | #d9480f |  | Primary \\| action. |");
    expect(design).toContain("| `body` | Text | sans | 15px | 22px | 400 |");
    expect(design).toContain("- Acme Sans 400 — `fonts/AcmeSans.woff2`");
    expect(design).toContain("### Spacing");
    expect(design).toContain("- Button — `components/Button/README.md`");
    expect(design).toContain("- `fonts/` — 1 files");
    const files = path.join(root, "design-system");
    expect(readFileSync(path.join(files, "fonts", "AcmeSans.woff2"))).toEqual(
      Buffer.from([1, 2, 3])
    );
    expect(existsSync(path.join(files, "components", "Button", "preview.html"))).toBe(true);
    // The download's own page files and junk are not part of the system.
    expect(existsSync(path.join(files, "SKILL.md"))).toBe(false);
    expect(existsSync(path.join(files, ".DS_Store"))).toBe(false);
    // Tokens only as tokens.json: the stylesheet a page links is written beside it.
    const css = readFileSync(path.join(files, "tokens.css"), "utf8");
    expect(css).toContain('@font-face{font-family:"Acme Sans";src:url("fonts/AcmeSans.woff2")');
    expect(css).toContain("--surface-100: #fbf7f1;");
    expect(css).toContain(':root[data-theme="dark"]{\n  --surface-100: #1d1a17;');
    expect(css).toContain('--font-sans: "Acme Sans", system-ui, sans-serif;');
  });

  it("never replaces a tokens.css the system brings itself", async () => {
    const source = writeTree({
      "tokens.json": JSON.stringify(TOKENS),
      "tokens.css": ":root{--own:1}",
      "README.md": "# Acme"
    });
    const root = project();
    expect((await importDesignSystem(source, root)).ok).toBe(true);
    expect(readFileSync(path.join(root, "design-system", "tokens.css"), "utf8")).toBe(
      ":root{--own:1}"
    );
  });

  it("derives the status on-roles of a stylesheet the system brings without them", async () => {
    const source = writeTree({
      "tokens.json": JSON.stringify(TOKENS),
      "tokens.css": ":root{--bg:#fff;--warn:#e8a33d;--success:#2d7e73;--success-on:#fff}",
      "components.css": ".card{color:var(--warn)}",
      "README.md": "# Acme"
    });
    const root = project();
    expect((await importDesignSystem(source, root)).ok).toBe(true);
    const tokens = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    expect(tokens).toContain(`--warn-on: ${contrastOn("var(--warn)")}`);
    expect(tokens).not.toContain("--success-on: color(");
    expect(tokens.match(/--success-on:/g)).toHaveLength(1);
    expect(readFileSync(path.join(root, "design-system", "components.css"), "utf8")).toBe(
      ".card{color:var(--warn)}"
    );
  });

  it("declares the system marker in the stylesheet that defines roles", async () => {
    const source = writeTree({
      "tokens.json": JSON.stringify(TOKENS),
      "tokens.css": "@import url(fonts.css);\n:root{--bg:#fff;--fg:#111}",
      "components.css": ".card{color:var(--fg)}",
      "README.md": "# Acme"
    });
    const root = project();
    expect((await importDesignSystem(source, root)).ok).toBe(true);
    const tokens = readFileSync(path.join(root, "design-system", "tokens.css"), "utf8");
    expect(tokens).toBe("@import url(fonts.css);\n:root{--design-system:;--bg:#fff;--fg:#111}");
    expect(readFileSync(path.join(root, "design-system", "components.css"), "utf8")).toBe(
      ".card{color:var(--fg)}"
    );
  });

  it("keeps the tokens when the README alone would fill the budget", async () => {
    const source = writeTree({
      "design-system.json": JSON.stringify(INDEX),
      "README.md": `# Acme\n\n${"Brand voice paragraph. ".repeat(2_000)}`,
      "tokens.json": JSON.stringify(TOKENS)
    });
    const root = project();
    expect((await importDesignSystem(source, root)).ok).toBe(true);
    const design = readFileSync(path.join(root, "DESIGN.md"), "utf8");
    expect(design.length).toBeLessThan(MAX_DESIGN_SYSTEM_LATIN_CHARS + 200);
    expect(design).toContain("| `surface-100` |");
    expect(design.split("# Acme").length).toBe(2);
  });

  it("takes a folder's DESIGN.md verbatim and copies its files", async () => {
    const source = writeTree({
      "minimal/DESIGN.md": "# Minimal Mono\n\n- **Primary:** `#111111`\n",
      "minimal/tokens.css": ":root { --ink: #111111; }",
      "minimal/README.md": "About this pack."
    });
    const root = project();
    const result = await importDesignSystem(source, root);
    expect(result).toEqual({
      ok: true,
      imported: { title: "Minimal Mono", layout: "markdown", files: 2, tokens: 0 }
    });
    expect(readFileSync(path.join(root, "DESIGN.md"), "utf8")).toBe(
      "# Minimal Mono\n\n- **Primary:** `#111111`\n"
    );
    expect(existsSync(path.join(root, "design-system", "tokens.css"))).toBe(true);
    // The entry is DESIGN.md itself, never a second copy among the files.
    expect(existsSync(path.join(root, "design-system", "DESIGN.md"))).toBe(false);
  });

  it("imports a folder in Mokun's own layout as that layout", async () => {
    // A design-system project's artifact: DESIGN.md + a specimen page + design-system/.
    const source = writeTree({
      "acme/DESIGN.md": "# Acme\n\nWarm and precise.\n",
      "acme/index.html": "<!doctype html><title>Specimen</title>",
      "acme/design-system/tokens.css": ":root { --bg: #ffffff; --accent: #d9480f; }",
      "acme/design-system/fonts/Acme.woff2": "font",
      "acme/design-system/assets/logos/acme.svg": "<svg/>"
    });
    const root = project();
    const result = await importDesignSystem(source, root);
    expect(result).toEqual({
      ok: true,
      imported: { title: "Acme", layout: "markdown", files: 3, tokens: 0 }
    });
    expect(existsSync(path.join(root, "design-system", "tokens.css"))).toBe(true);
    expect(existsSync(path.join(root, "design-system", "fonts", "Acme.woff2"))).toBe(true);
    expect(existsSync(path.join(root, "design-system", "assets", "logos", "acme.svg"))).toBe(true);
    expect(existsSync(path.join(root, "design-system", "design-system"))).toBe(false);
    expect(existsSync(path.join(root, "design-system", "index.html"))).toBe(false);
  });

  it("imports one Markdown file and drops files of an earlier import", async () => {
    const root = project();
    await importDesignSystem(writeTree({ "DESIGN.md": "# Old", "tokens.css": "x" }), root);
    expect(existsSync(path.join(root, "design-system"))).toBe(true);
    const file = path.join(makeTempDirSync("design-import-md-"), "brand-book.md");
    writeFileSync(file, "Calm colors only.\n");
    const result = await importDesignSystem(file, root);
    expect(result).toEqual({
      ok: true,
      imported: { title: "brand-book", layout: "markdown", files: 0, tokens: 0 }
    });
    expect(readFileSync(path.join(root, "DESIGN.md"), "utf8")).toBe("Calm colors only.\n");
    expect(existsSync(path.join(root, "design-system"))).toBe(false);
  });

  it("never copies entries that leave the system folder", async () => {
    const outside = writeTree({ "secret.txt": "token" });
    const source = writeTree({ "DESIGN.md": "# Linked", "a.css": "x" });
    symlinkSync(path.join(outside, "secret.txt"), path.join(source, "secret.txt"));
    const root = project();
    expect((await importDesignSystem(source, root)).ok).toBe(true);
    expect(existsSync(path.join(root, "design-system", "a.css"))).toBe(true);
    expect(existsSync(path.join(root, "design-system", "secret.txt"))).toBe(false);

    const zipRoot = project();
    const zip = writeZip({ "DESIGN.md": "# Zipped", "../evil.txt": "x", "/abs.txt": "x" });
    expect((await importDesignSystem(zip, zipRoot)).ok).toBe(true);
    expect(existsSync(path.join(zipRoot, "..", "evil.txt"))).toBe(false);
    expect(existsSync(path.join(zipRoot, "design-system"))).toBe(false);
  });

  it("refuses a source without a design system and leaves the project untouched", async () => {
    const root = project();
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, "DESIGN.md"), "# Keep me");
    const result = await importDesignSystem(writeTree({ "a.txt": "x", "b.css": "y" }), root);
    expect(result).toMatchObject({ ok: false, code: "import_no_system" });
    const other = path.join(makeTempDirSync("design-import-bad-"), "photo.png");
    writeFileSync(other, "not a zip");
    expect((await importDesignSystem(other, root)).ok).toBe(false);
    expect(await importDesignSystem(path.join(root, "gone"), root)).toMatchObject({
      code: "import_source_missing",
      error: "The selected item no longer exists."
    });
    expect(readFileSync(path.join(root, "DESIGN.md"), "utf8")).toBe("# Keep me");
  });

  it("is replaced by a pack system the user picks later", async () => {
    const root = project();
    await importDesignSystem(writeTree({ "DESIGN.md": "# Imported", "a.css": "x" }), root);
    const pack = makeTempDirSync("design-import-pack-");
    writeFileSync(
      path.join(pack, "index.json"),
      JSON.stringify({ outputTypes: {}, designSystems: [{ id: "mono", title: "Mono" }] })
    );
    mkdirSync(path.join(pack, "design-systems", "mono"), { recursive: true });
    writeFileSync(path.join(pack, "design-systems", "mono", "DESIGN.md"), "# Mono");
    expect(writeProjectDesignSystem(root, "mono", { overwrite: true, dir: pack })).toBe(true);
    expect(readFileSync(path.join(root, "DESIGN.md"), "utf8")).toBe("# Mono");
    expect(existsSync(path.join(root, "design-system"))).toBe(false);
  });
});

describe("readDesignSystem", () => {
  it("reads a skill package whose system folder holds tokens.json without an index", async () => {
    const tokens = {
      ...TOKENS,
      name: "Acme Glass",
      color: {
        ...TOKENS.color,
        tokens: [
          { name: "bg", value: { light: "#f2f2f4", dark: "#0e0e13" } },
          { name: "ink2", value: { light: "rgba(21,19,29,.64)", dark: "#fff" } },
          { name: "ink", value: { light: "#15131d", dark: "rgba(255,255,255,.95)" } },
          { name: "pri", value: { light: "#15131D", dark: "#fff" } },
          { name: "paper", value: "#fff" },
          { name: "coral", value: { light: "rgb(255, 75, 75)", dark: "#ff6b6b" } },
          { name: "violet", value: { light: "#6d4ae0ff", dark: "#8f74ff" } },
          { name: "green", value: { light: "#2fb36b", dark: "#2fb36b" } }
        ]
      }
    };
    const source = writeZip({
      "acme-glass/README.md": "# Acme Glass\n\nHow to use the zip.",
      "acme-glass/SKILL.md": "---\nname: acme-glass\n---\n# Acme Glass for the model",
      "acme-glass/design-system/README.md":
        "The **calm** look of `Acme` products.\nSecond line.\n\n## Rules\n\n1. One accent.",
      "acme-glass/design-system/tokens.json": JSON.stringify(tokens),
      "acme-glass/design-system/tokens.css": ":root{}",
      "acme-glass/design-system/fonts/Acme.ttf": new Uint8Array([7])
    });
    const read = await readDesignSystem(source);
    if (!read.ok) throw new Error(read.error);
    const { system } = read;
    expect(system.title).toBe("Acme Glass");
    expect(system.layout).toBe("files");
    expect(system.summary).toBe("The calm look of Acme products. Second line.");
    // Declaration order, first theme, opaque only, duplicates folded.
    expect(system.swatches).toEqual(["#F2F2F4", "#15131D", "#FFFFFF", "#FF4B4B", "#6D4AE0"]);
    expect([...system.files.keys()].sort()).toEqual([
      "README.md",
      "fonts/Acme.ttf",
      "tokens.css",
      "tokens.json"
    ]);
    expect(system.markdown.startsWith("# Acme Glass\n\nThe **calm** look")).toBe(true);
    expect(system.markdown).toContain("| `coral` | rgb(255, 75, 75) | #ff6b6b |  |");
  });

  it("falls back to the text's hex colors for a Markdown system", async () => {
    const file = path.join(makeTempDirSync("design-import-md-"), "brand.md");
    writeFileSync(file, "# Brand\n\nInk `#111111`, accent #2f6feb, ink again #111111.\n");
    const read = await readDesignSystem(file);
    expect(read.ok && read.system.swatches).toEqual(["#111111", "#2F6FEB"]);
    expect(read.ok && read.system.summary).toBe("Ink #111111, accent #2f6feb, ink again #111111.");
  });
});

describe("opaqueHexColor", () => {
  it("reads opaque hex and rgb colors and skips translucent ones", () => {
    expect(opaqueHexColor("#abc")).toBe("#AABBCC");
    expect(opaqueHexColor("#AbCdEf")).toBe("#ABCDEF");
    expect(opaqueHexColor("#abcdefff")).toBe("#ABCDEF");
    expect(opaqueHexColor("#abcdef80")).toBeNull();
    expect(opaqueHexColor("rgb(255 0 16)")).toBe("#FF0010");
    expect(opaqueHexColor("rgba(1,2,3,1)")).toBe("#010203");
    expect(opaqueHexColor("rgba(1,2,3,.5)")).toBeNull();
    expect(opaqueHexColor("rgb(1 2 3 / 100%)")).toBe("#010203");
    expect(opaqueHexColor("rgb(300,0,0)")).toBeNull();
    expect(opaqueHexColor("var(--ink)")).toBeNull();
  });
});

describe("renderDesignTokens", () => {
  it("writes a per-theme value outside the color family theme by theme", () => {
    const rendered = renderDesignTokens({
      shadow: { tokens: [{ name: "glass", value: { light: "0 1px a", dark: "0 2px b" } }] }
    });
    expect(rendered?.markdown).toContain("| `glass` | light: 0 1px a; dark: 0 2px b |  |");
  });

  it("skips name-to-value maps it cannot read instead of guessing", () => {
    expect(renderDesignTokens({ color: { brand: { $value: "#f00" } } })).toBeNull();
    expect(renderDesignTokens("nope")).toBeNull();
  });
});

describe("imported design system fact", () => {
  it("keeps the imported title only without a pack system", () => {
    expect(
      normalizeDesignProjectFact({ outputType: "website", importedDesignSystem: "  Acme\n Brand " })
    ).toEqual({ outputType: "website", importedDesignSystem: "Acme Brand" });
    expect(
      normalizeDesignProjectFact({
        outputType: "website",
        designSystem: "mono",
        importedDesignSystem: "Acme"
      })
    ).toEqual({ outputType: "website", designSystem: "mono" });
    expect(
      designProjectSummaryLine({ outputType: "website", importedDesignSystem: "Acme" })
    ).toContain("Design system: Acme, imported by the user");
  });
});
