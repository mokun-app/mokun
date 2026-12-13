import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { designThemeFromCss, designThemeFromTokens } from "./design-system-theme.js";
import { readProjectDesignSystemTheme } from "./design-system-theme-source.js";
import {
  parseDesignTokens,
  parseDesignTokensCss,
  renderDesignTokensCss
} from "./design-system-tokens.js";

const SESSION = "35d76c35-ca04-4e06-b60e-e89c676d9476";

const PACK_TOKENS = `/* header with a { brace } in a comment */
:root {
  --bg: #fafafa;
  --surface: #ffffff;
  --surface-warm: var(--surface);
  --fg: #111111;
  --fg-2: var(--fg);
  --muted: #6b6b6b;
  --border: #e5e5e5;
  --accent: #2f6feb;
  --accent-hover: color-mix(in oklab, var(--accent), black 8%);
  --font-display: "Inter", -apple-system, system-ui, sans-serif;
  --font-body: var(--font-display);
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
}`;

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function designProject(fact: unknown = { outputType: "dashboard" }): {
  root: string;
  chat: string;
} {
  const root = makeTempDirSync("mokun-design-theme-");
  const chat = path.join(root, "chats", SESSION);
  mkdirSync(chat, { recursive: true });
  writeFileSync(
    path.join(root, ".mokun-chat-project.json"),
    JSON.stringify({ id: "p", design: fact })
  );
  return { root, chat };
}

describe("parseDesignTokensCss", () => {
  it("keeps each block's custom properties with its selector path", () => {
    const blocks = parseDesignTokensCss(
      `:root{--bg:#fff;color:red;--fg:#111}@media (prefers-color-scheme: dark){:root{--bg:#000}}`
    );
    expect(blocks.map((block) => [block.path, Object.fromEntries(block.vars)])).toEqual([
      [[":root"], { bg: "#fff", fg: "#111" }],
      [["@media (prefers-color-scheme: dark)", ":root"], { bg: "#000" }]
    ]);
  });
});

describe("designThemeFromCss", () => {
  it("reads roles, fonts and radii from the pack schema and resolves aliases", () => {
    const theme = designThemeFromCss(PACK_TOKENS)!;
    expect(theme.palettes).toEqual([
      {
        bg: "#fafafa",
        surface: "#ffffff",
        fg: "#111111",
        "fg-2": "#111111",
        muted: "#6b6b6b",
        border: "#e5e5e5",
        accent: "#2f6feb"
      }
    ]);
    expect(theme.fonts).toEqual({
      display: '"Inter", -apple-system, system-ui, sans-serif',
      body: '"Inter", -apple-system, system-ui, sans-serif'
    });
    expect(theme.radii).toEqual({ sm: "8px", md: "12px", lg: "16px" });
  });

  it("adds a dark block as a second palette over the base", () => {
    const theme = designThemeFromCss(
      `:root{--bg:#fff;--fg:#111;--accent:#2f6feb}[data-theme="dark"]{--bg:#0b0b0b;--fg:#eee}`
    )!;
    expect(theme.palettes).toEqual([
      { bg: "#fff", fg: "#111", accent: "#2f6feb" },
      { bg: "#0b0b0b", fg: "#eee", accent: "#2f6feb" }
    ]);
  });

  it("lets a canonical name win over an identifier alias and is null without tokens", () => {
    expect(
      designThemeFromCss(`:root{--background:#eee;--bg:#fff;--primary:#f00}`)!.palettes
    ).toEqual([{ bg: "#fff", accent: "#f00" }]);
    expect(designThemeFromCss("body { color: red }")).toBeNull();
  });
});

describe("designThemeFromTokens", () => {
  it("reads one palette per declared color theme, families and radius", () => {
    const theme = designThemeFromTokens(
      parseDesignTokens({
        color: {
          themes: [
            { id: "light", name: "Light" },
            { id: "dark", name: "Dark" }
          ],
          tokens: [
            { name: "bg", value: { light: "#f2f2f4", dark: "#0e0e13" } },
            { name: "ink", value: { light: "#15131d", dark: "#ffffff" } },
            { name: "accent", value: "#d9480f" }
          ]
        },
        type: { families: { display: "Fraunces, serif", body: "Inter, sans-serif" } },
        radius: { tokens: [{ name: "radius-md", value: "8px" }] }
      })
    )!;
    expect(theme.palettes).toEqual([
      { bg: "#f2f2f4", fg: "#15131d", accent: "#d9480f" },
      { bg: "#0e0e13", fg: "#ffffff", accent: "#d9480f" }
    ]);
    expect(theme.fonts).toEqual({ display: "Fraunces, serif", body: "Inter, sans-serif" });
    expect(theme.radii).toEqual({ md: "8px" });
  });
});

describe("readProjectDesignSystemTheme", () => {
  it("is null outside a design project, even with tokens on disk", () => {
    const root = makeTempDirSync("mokun-design-theme-");
    write(path.join(root, "DESIGN.md"), "# Docs");
    write(path.join(root, "tokens.css"), PACK_TOKENS);
    expect(readProjectDesignSystemTheme(root, null)).toBeNull();
  });

  it("themes a plain chat project from the system it holds, and is null without one", () => {
    const { root, chat } = designProject(null);
    write(path.join(root, "tokens.css"), PACK_TOKENS);
    expect(readProjectDesignSystemTheme(chat, null)).toBeNull();
    write(path.join(root, "DESIGN.md"), "# Mine");
    expect(readProjectDesignSystemTheme(chat, null)).toMatchObject({
      source: "tokens.css",
      palettes: [{ bg: "#fafafa" }]
    });
  });

  it("is null in a design project without DESIGN.md", () => {
    const { root, chat } = designProject();
    write(path.join(root, "tokens.css"), PACK_TOKENS);
    expect(readProjectDesignSystemTheme(chat, null)).toBeNull();
  });

  it("prefers the project's tokens.css, then the imported files", () => {
    const { root, chat } = designProject();
    write(path.join(root, "DESIGN.md"), "# Mine");
    write(
      path.join(root, "design-system", "acme", "tokens.json"),
      JSON.stringify({ color: { tokens: [{ name: "bg", value: "#101010" }] } })
    );
    expect(readProjectDesignSystemTheme(chat, null)).toMatchObject({
      source: "design-system/acme/tokens.json",
      palettes: [{ bg: "#101010" }]
    });
    write(path.join(root, "tokens.css"), PACK_TOKENS);
    expect(readProjectDesignSystemTheme(chat, null)).toMatchObject({
      source: "tokens.css",
      palettes: [{ bg: "#fafafa" }]
    });
  });

  it("falls back to the pack system's tokens only while DESIGN.md is its unchanged copy", () => {
    const pack = makeTempDirSync("mokun-design-pack-");
    write(
      path.join(pack, "index.json"),
      JSON.stringify({ designSystems: [{ id: "default", title: "Neutral" }] })
    );
    write(path.join(pack, "design-systems", "default", "DESIGN.md"), "# Neutral Modern\n");
    write(path.join(pack, "design-systems", "default", "tokens.css"), PACK_TOKENS);
    const { root, chat } = designProject({ outputType: "dashboard", designSystem: "default" });
    write(path.join(root, "DESIGN.md"), "# Neutral Modern\n");
    expect(readProjectDesignSystemTheme(chat, pack)).toMatchObject({ source: "pack:default" });
    write(path.join(root, "DESIGN.md"), "# Neutral Modern, edited\n");
    expect(readProjectDesignSystemTheme(chat, pack)).toBeNull();
  });

  it("reads custom properties written in DESIGN.md itself", () => {
    const { root, chat } = designProject();
    write(
      path.join(root, "DESIGN.md"),
      "# Brand\n\n```css\n:root { --bg: #fff; --fg: #222; }\n```\n"
    );
    expect(readProjectDesignSystemTheme(chat, null)).toMatchObject({
      source: "DESIGN.md",
      palettes: [{ bg: "#fff", fg: "#222" }]
    });
  });
});

describe("theme roles beyond the palette", () => {
  const SYSTEM = `@font-face{font-family:"Brand Sans";src:url("fonts/Brand.woff2") format("woff2"),url(https://cdn.example/x.woff2);font-weight:400 700}
@font-face{font-family:Remote;src:url(https://cdn.example/r.woff2)}
:root{
  --bg:#ffffff;--fg:#111111;--accent:#2f6feb;--focus-ring:0 0 0 3px #2f6feb;
  --chart-grid:#eeeeee;--chart-3:#10b981;--chart-1:#2f6feb;--chart-2:#f59e0b;
  --violet:#6d4ae0;--tint:rgba(0,0,0,.05);--alias:var(--violet);
  --shadow-sm:0 1px 2px rgba(0,0,0,.1);--shadow-lg:0 12px 40px rgba(0,0,0,.2);
  --space-1:4px;--space-2:8px;--gap:12px;
  --radius-chip:4px;--radius-card:12px;--radius-window:20px;--radius-pill:999px;
  --font-sans:"Brand Sans", system-ui;
}
[data-theme="dark"]{--bg:#0b0b0f;--fg:#f5f5f5;--chart-1:#7aa2ff;--shadow-sm:0 1px 2px rgba(0,0,0,.6)}
.btn{--accent:#ff0000}`;

  it("reads series in number order, shadows, focus ring, spacing, radii and font files", () => {
    const theme = designThemeFromCss(SYSTEM)!;
    const [light, dark] = theme.palettes;
    expect(theme.palettes).toHaveLength(2);
    expect(light!.series).toEqual(["#2f6feb", "#f59e0b", "#10b981"]);
    expect(dark!.series).toEqual(["#7aa2ff", "#f59e0b", "#10b981"]);
    expect(light!.focusRing).toBe("0 0 0 3px #2f6feb");
    expect(light!.focus).toBeUndefined();
    expect(light!.shadows?.map((s) => s.name)).toEqual(["--shadow-sm", "--shadow-lg"]);
    expect(dark!.shadows?.[0]?.value).toBe("0 1px 2px rgba(0,0,0,.6)");
    // Own hues: literal colors without a role; aliases never count.
    expect(light!.others?.map((t) => t.name)).toEqual(["--chart-grid", "--violet", "--tint"]);
    expect(theme.spacing?.map((t) => t.value)).toEqual(["4px", "8px", "12px"]);
    expect(theme.radii).toEqual({ sm: "4px", md: "12px", lg: "20px" });
    expect(theme.fontFaces).toEqual([
      { family: "Brand Sans", src: "fonts/Brand.woff2", weight: "400 700" }
    ]);
    expect(theme.names).toMatchObject({
      colors: { bg: "--bg", fg: "--fg", accent: "--accent" },
      focusRing: "--focus-ring",
      series: ["--chart-1", "--chart-2", "--chart-3"],
      shadows: ["--shadow-sm", "--shadow-lg"],
      spacing: ["--space-1", "--space-2", "--gap"],
      fonts: { body: "--font-sans" }
    });
    expect(theme.names?.others).toContain("--chart-grid");
  });

  it("reads token families by their family name in tokens.json", () => {
    const theme = designThemeFromTokens(
      parseDesignTokens({
        color: {
          themes: [{ id: "light" }, { id: "dark" }],
          tokens: [
            { name: "bg", value: { light: "#ffffff", dark: "#000000" } },
            { name: "fg", value: { light: "#111111", dark: "#eeeeee" } }
          ]
        },
        dataviz: { tokens: [{ name: "blue", value: { light: "#1d4ed8", dark: "#93c5fd" } }] },
        elevation: { tokens: [{ name: "card", value: "0 2px 6px rgba(0,0,0,.2)" }] },
        spacing: { tokens: [{ name: "s", value: "8px" }] },
        type: { fonts: [{ family: "Brand", file: "fonts/Brand.ttf", weight: "400" }] }
      })
    )!;
    expect(theme.palettes.map((p) => p.series)).toEqual([["#1d4ed8"], ["#93c5fd"]]);
    expect(theme.palettes[0]!.shadows).toEqual([
      { name: "--card", value: "0 2px 6px rgba(0,0,0,.2)" }
    ]);
    expect(theme.spacing).toEqual([{ name: "--s", value: "8px" }]);
    expect(theme.fontFaces).toEqual([{ family: "Brand", src: "fonts/Brand.ttf", weight: "400" }]);
  });

  it("reads a tokens.json and the stylesheet printed from it alike", () => {
    const parsed = parseDesignTokens({
      color: {
        themes: [{ id: "light" }, { id: "dark" }],
        tokens: [
          { name: "bg", value: { light: "#fafafa", dark: "#101014" } },
          { name: "ink", value: { light: "#15131d", dark: "#ffffff" } },
          { name: "coral", value: "#ff4b4b" },
          { name: "chart-1", value: { light: "#6d4ae0", dark: "#a08cff" } }
        ]
      },
      shadow: {
        tokens: [
          { name: "shadow-md", value: { light: "0 4px 8px #0002", dark: "0 4px 8px #0008" } }
        ]
      },
      type: {
        families: { sans: "Brand, sans-serif" },
        fonts: [{ family: "Brand", file: "fonts/Brand.woff2", weight: "400 700" }]
      }
    });
    const css = renderDesignTokensCss(parsed)!;
    expect(css).toContain(
      '@font-face{font-family:"Brand";src:url("fonts/Brand.woff2") format("woff2");font-weight:400 700;font-display:swap}'
    );
    expect(css).toContain('@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){');
    expect(css).toContain(':root[data-theme="dark"]{');
    const fromCss = designThemeFromCss(css)!;
    const fromJson = designThemeFromTokens(parsed)!;
    expect(fromCss.palettes).toEqual(fromJson.palettes);
    expect(fromCss.fonts).toEqual(fromJson.fonts);
    expect(fromCss.fontFaces).toEqual(fromJson.fontFaces);
  });
});
