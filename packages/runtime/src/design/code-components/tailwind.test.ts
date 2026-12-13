import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { writeTailwindLibrary } from "../fixtures/tailwind-library/build.js";
import { buildBundle, ownToolchain } from "./bundle.js";
import { findComponents } from "./find.js";
import { loadSvelteCompiler } from "./svelte.js";
import {
  candidatesOf,
  compileTailwind,
  entrySheet,
  loadTailwind,
  stylesheetLoader
} from "./tailwind.js";
import { readSheetFiles } from "./tokens.js";

const own = ownToolchain();
const ready = own !== null && loadSvelteCompiler() !== null && loadTailwind() !== null;

async function build(root: string, withSheets = true) {
  const found = await findComponents(root);
  const entries = found.components.map((component) => ({
    key: component.name,
    file: path.join(root, component.file),
    exportName: component.exportedAs.includes(component.name)
      ? component.name
      : (component.exportedAs[0] ?? "default"),
    framework: component.framework
  }));
  const sheets = withSheets ? await readSheetFiles(root) : [];
  return buildBundle(own!, root, entries, "Dusk", found.aliases, sheets);
}

describe("the entry sheet", () => {
  const sheet = (file: string, text: string) => ({ file, text });
  const plain = sheet("src/plain.css", ".a { color: red; }");

  it("is a sheet that imports tailwindcss or holds @tailwind directives, none otherwise", () => {
    expect(entrySheet([plain], ["src/A.tsx"])).toBeNull();
    expect(entrySheet([sheet("a.css", '@import "tailwindcss-animate";')], ["A.tsx"])).toBeNull();
    expect(entrySheet([sheet("a.css", '/* @import "tailwindcss"; */')], ["A.tsx"])).toBeNull();
    expect(entrySheet([sheet("a.css", "@tailwind base;")], ["A.tsx"])?.file).toBe("a.css");
    expect(entrySheet([sheet("a.css", "@import 'tailwindcss/theme.css';")], ["A.tsx"])?.file).toBe(
      "a.css"
    );
  });

  it("prefers the nearest to the components, then @theme, then the shortest path", () => {
    const tw = '@import "tailwindcss";';
    const far = sheet("docs/site.css", tw);
    const near = sheet("packages/ui/src/app.css", tw);
    const components = ["packages/ui/src/a/Button.tsx", "packages/ui/src/b/Tag.tsx"];
    expect(entrySheet([far, near], components)?.file).toBe(near.file);
    const themed = sheet("src/b/theme.css", `${tw}\n@theme { --color-x: red; }`);
    const bare = sheet("src/a/x.css", tw);
    expect(entrySheet([bare, themed], ["src/a/A.tsx"])?.file).toBe(bare.file);
    expect(entrySheet([bare, themed], ["src/A.tsx"])?.file).toBe(themed.file);
    expect(
      entrySheet([sheet("src/long-name.css", tw), sheet("src/a.css", tw)], ["src/A.tsx"])?.file
    ).toBe("src/a.css");
  });
});

describe("candidatesOf", () => {
  it("splits on whitespace, quotes, backticks and backslashes, keeping each token once", () => {
    const js = 'a("p-4 bg-x",`m-2 ${u} mt-1`,"p-4");s=\'<i class=\\"ring-2 z-10\\">\'';
    const tokens = candidatesOf(js);
    expect(tokens).toEqual(
      expect.arrayContaining(["p-4", "bg-x", "m-2", "mt-1", "ring-2", "z-10"])
    );
    expect(tokens.filter((token) => token === "p-4")).toHaveLength(1);
    expect(tokens.every((token) => !/[\s"'`\\]/.test(token))).toBe(true);
  });
});

describe.skipIf(!ready)("the Tailwind CSS of a bundle", () => {
  it("holds the utilities of plain strings and template literals in React and Svelte, with the custom color", async () => {
    const root = makeTempDirSync("mokun-tailwind-v4-");
    writeTailwindLibrary(root);
    const bundle = (await build(root))!;
    const css = bundle.css;
    for (const klass of [
      "bg-brand-700",
      "inline-flex",
      "px-4",
      "rounded-lg",
      "shadow-xl",
      "shadow-sm",
      "uppercase",
      "ring-2",
      "tracking-wide",
      "tracking-tight",
      "border-b-4"
    ]) {
      expect(css, klass).toContain(`.${klass}`);
    }
    expect(css).toMatch(/--color-brand-700:\s*#1d4ed8/);
    expect(css).toMatch(/\.bg-brand-700\s*\{\s*background-color:\s*var\(--color-brand-700\)/);
    // Only a source comment and an unused file name it.
    expect(css).not.toContain("fuchsia-950");
    // The compile read nothing of the codebase's plugin or config, and says they were set aside.
    expect(bundle.tailwind).toEqual({ sheet: "src/app.css", skipped: true });
  });

  it("keeps the base reset in a layer, so unlayered page rules win", async () => {
    const root = makeTempDirSync("mokun-tailwind-layers-");
    writeTailwindLibrary(root);
    const { css } = (await build(root))!;
    expect(css).toMatch(/@layer theme, base, components, utilities;/);
    const base = css.slice(css.indexOf("@layer base"));
    expect(base.slice(0, 400)).toContain("box-sizing: border-box");
    expect(css.slice(0, css.indexOf("@layer theme")).includes("box-sizing")).toBe(false);
  });

  it("records the entry sheet as an input of every component, last", async () => {
    const root = makeTempDirSync("mokun-tailwind-inputs-");
    writeTailwindLibrary(root);
    const { inputs } = (await build(root))!;
    expect(inputs.size).toBe(2);
    for (const files of inputs.values()) {
      expect(files[0]).toMatch(/^src\/(Button\.tsx|Tag\.svelte)$/);
      expect(files.at(-1)).toBe("src/app.css");
    }
  });

  it("leaves a codebase with no Tailwind sheet byte-identical and never loads the package", async () => {
    const root = makeTempDirSync("mokun-tailwind-none-");
    writeTailwindLibrary(root, { "src/app.css": ".plain { color: red; }\n" });
    const withSheets = (await build(root))!;
    const without = (await build(root, false))!;
    expect(withSheets.css).toBe(without.css);
    expect(withSheets.js).toBe(without.js);
    expect(withSheets.tailwind).toBeUndefined();
    const load = vi.fn(() => null);
    const sheets = await readSheetFiles(root);
    expect(
      await compileTailwind({
        root,
        sheets,
        components: ["src/Button.tsx"],
        js: "x",
        aliases: [],
        load
      })
    ).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("gives a v3 sheet the default utilities and says its JS config was not read", async () => {
    const root = makeTempDirSync("mokun-tailwind-v3-");
    writeTailwindLibrary(root, {
      "src/app.css": "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n"
    });
    const bundle = (await build(root))!;
    expect(bundle.css).toContain(".px-4");
    expect(bundle.css).toContain(".uppercase");
    expect(bundle.css).not.toContain("--color-brand-700");
    expect(bundle.tailwind).toEqual({ sheet: "src/app.css", skipped: true });
  });

  it("leaves the stylesheet as it was when the sheet does not compile, with the reason", async () => {
    const root = makeTempDirSync("mokun-tailwind-broken-");
    writeTailwindLibrary(root, {
      "src/app.css": '@import "tailwindcss";\n.x { @apply bg-never-defined-9; }\n'
    });
    const bundle = (await build(root))!;
    const plain = (await build(root, false))!;
    expect(bundle.css).toBe(plain.css);
    expect(bundle.tailwind?.error).toMatch(/bg-never-defined-9/);
    expect(bundle.inputs.get("Button")!.at(-1)).toBe("src/app.css");
  });

  it("compiles an import of a package that is not installed as empty, keeping the theme", async () => {
    const root = makeTempDirSync("mokun-tailwind-missing-");
    writeTailwindLibrary(root, {
      "src/app.css": `@import "tailwindcss";\n@import "dusk-preset/theme.css";\n@import "./missing-local.css";\n@theme { --color-brand-700: #1d4ed8; }\n`
    });
    const bundle = (await build(root))!;
    expect(bundle.tailwind?.error).toBeUndefined();
    expect(bundle.css).toContain("--color-brand-700");
  });

  it("reads a sheet of the codebase, its relative imports and its node_modules, and records the ones that are its own", async () => {
    const root = makeTempDirSync("mokun-tailwind-imports-");
    writeTailwindLibrary(root, {
      "src/app.css": `@import "tailwindcss";\n@import "./theme/colors.css";\n@import "dusk-preset/theme.css";\n`,
      "src/theme/colors.css": "@theme { --color-brand-700: #1d4ed8; }\n",
      "node_modules/dusk-preset/theme.css": "@theme static { --color-accent-500: #ff8800; }\n"
    });
    const bundle = (await build(root))!;
    expect(bundle.css).toMatch(/--color-brand-700:\s*#1d4ed8/);
    expect(bundle.css).toMatch(/--color-accent-500:\s*#ff8800/);
    expect(bundle.inputs.get("Button")!.slice(-2)).toEqual(["src/app.css", "src/theme/colors.css"]);
  });
});

describe("the stylesheet loader", () => {
  it("refuses a sheet outside the codebase before reading it", async () => {
    const parent = makeTempDirSync("mokun-tailwind-confine-");
    const root = path.join(parent, "repo");
    mkdirSync(path.join(root, "src"), { recursive: true });
    writeFileSync(path.join(parent, "secret.css"), "@theme { --color-leak: #010203; }\n");
    const read = vi.fn(async () => "never");
    const loader = stylesheetLoader({
      root,
      tailwindDir: path.join(parent, "tw"),
      aliases: [],
      read
    });
    const loaded = await loader.load("../../secret.css", path.join(root, "src"));
    expect(loaded.content).toBe("");
    expect(read).not.toHaveBeenCalled();
    expect(loader.files.size).toBe(0);
  });

  it("refuses a link inside the codebase that leads out of it", async () => {
    const parent = makeTempDirSync("mokun-tailwind-link-");
    const root = path.join(parent, "repo");
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(parent, "secret.css"), "x");
    const { symlinkSync } = await import("node:fs");
    symlinkSync(path.join(parent, "secret.css"), path.join(root, "linked.css"));
    const read = vi.fn(async () => "never");
    const loader = stylesheetLoader({
      root,
      tailwindDir: path.join(parent, "tw"),
      aliases: [],
      read
    });
    expect((await loader.load("./linked.css", root)).content).toBe("");
    expect(read).not.toHaveBeenCalled();
  });

  it("resolves a path alias of the codebase", async () => {
    const root = makeTempDirSync("mokun-tailwind-alias-");
    mkdirSync(path.join(root, "styles"), { recursive: true });
    writeFileSync(path.join(root, "styles", "tokens.css"), "@theme { --color-a: red; }");
    const loader = stylesheetLoader({
      root,
      tailwindDir: path.join(root, "tw"),
      aliases: [{ dir: "", pattern: "@styles/", target: "styles/", wildcard: true }]
    });
    const loaded = await loader.load("@styles/tokens.css", path.join(root, "src"));
    expect(loaded.content).toContain("--color-a");
    expect([...loader.files]).toEqual(["styles/tokens.css"]);
  });
});
