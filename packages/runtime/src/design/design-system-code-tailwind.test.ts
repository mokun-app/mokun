import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { ownToolchain } from "./code-components/bundle.js";
import { loadSvelteCompiler } from "./code-components/svelte.js";
import { loadTailwind } from "./code-components/tailwind.js";
import type { RenderInput, RenderedComponent } from "./code-components/render.js";
import { codeComponentFiles } from "./design-system-code-components.js";
import { resyncCodeComponents } from "./design-system-code-resync.js";
import { writeTailwindLibrary } from "./fixtures/tailwind-library/build.js";

const ready = ownToolchain() !== null && loadSvelteCompiler() !== null && loadTailwind() !== null;
const text = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

/** The browser is faked (each requested component renders one element, `failing` keys fail); the bundler is the real one. */
const browser =
  (asked: string[][] = [], failing: readonly string[] = []) =>
  async (input: RenderInput): Promise<Map<string, RenderedComponent>> => {
    asked.push(input.requests.map((request) => request.key));
    return new Map(
      input.requests.map((request) => [
        request.key,
        failing.includes(request.key)
          ? { variants: [], error: "needs data it was not given" }
          : {
              variants: [
                { label: null, html: `<div class="${request.key.toLowerCase()}">x</div>` }
              ],
              picture: new Uint8Array([1, 2, 3])
            }
      ])
    );
  };

function writeSystem(files: ReadonlyMap<string, Uint8Array>): string {
  const systemDir = path.join(makeTempDirSync("mokun-tailwind-design-"), "design-system");
  for (const [rel, bytes] of files) {
    const target = path.join(systemDir, ...rel.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  return systemDir;
}

describe.skipIf(!ready)("a Tailwind codebase, through codeComponentFiles", () => {
  it("ships the compiled CSS, names its sheet as an input of every component and says what was set aside", async () => {
    const root = makeTempDirSync("mokun-tailwind-import-");
    writeTailwindLibrary(root);
    const out = (await codeComponentFiles({ root, render: browser() }))!;
    const css = text(out.files.get("components/bundle.css"));
    expect(css).toContain(".bg-brand-700");
    expect(css).toMatch(/--color-brand-700:\s*#1d4ed8/);
    expect(out.tailwind).toEqual({ sheet: "src/app.css", skipped: true });
    expect(out.readme).toContain("Tailwind CSS Mokun compiled from `src/app.css`");
    expect(out.warnings.map((warning) => warning.code)).toEqual([
      "code_components_tailwind_config"
    ]);
    for (const entry of out.index) {
      expect((entry.inputs ?? []).map((input) => input.file)).toContain("src/app.css");
    }
  });

  it("reports a sheet that does not compile and ships the CSS the components had", async () => {
    const root = makeTempDirSync("mokun-tailwind-import-broken-");
    writeTailwindLibrary(root, {
      "src/app.css": '@import "tailwindcss";\n.x { @apply bg-never-defined-9; }\n'
    });
    const out = (await codeComponentFiles({ root, render: browser() }))!;
    expect(text(out.files.get("components/bundle.css"))).not.toContain("tailwindcss v");
    const failed = out.warnings.find(
      (warning) => warning.code === "code_components_tailwind_failed"
    );
    expect(failed?.args?.detail).toMatch(/bg-never-defined-9/);
    expect(failed?.text).toMatch(/bg-never-defined-9/);
    expect(out.readme).not.toContain("Tailwind CSS");
  });

  it("marks every component stale when the entry sheet changes, and a partial rebuild keeps the CSS", async () => {
    const root = makeTempDirSync("mokun-tailwind-resync-");
    writeTailwindLibrary(root);
    const first = (await codeComponentFiles({ root, render: browser() }))!;
    const systemDir = writeSystem(first.files);
    const sheet = path.join(root, "src/app.css");
    writeFileSync(sheet, readFileSync(sheet, "utf8").replace("#1d4ed8", "#0f766e"));
    const changed = await resyncCodeComponents({
      systemDir,
      roots: [root],
      hashes: {},
      pending: [],
      limit: 10,
      render: browser()
    });
    expect(changed.changed.sort()).toEqual(["button", "tag"]);
    expect(
      text(new Uint8Array(readFileSync(path.join(systemDir, "components/bundle.css"))))
    ).toMatch(/--color-brand-700:\s*#0f766e/);

    // Only the Svelte component changes: the React one is not rebuilt and the stylesheet still holds its utilities.
    const tag = path.join(root, "src/Tag.svelte");
    writeFileSync(tag, `${readFileSync(tag, "utf8")}\n<!-- changed -->\n`);
    const asked: string[][] = [];
    const partial = await resyncCodeComponents({
      systemDir,
      roots: [root],
      hashes: changed.hashes,
      pending: [],
      limit: 10,
      render: browser(asked)
    });
    expect(partial.rebuilt).toEqual(["tag"]);
    expect(asked.flat()).toEqual(["Tag"]);
    const css = readFileSync(path.join(systemDir, "components/bundle.css"), "utf8");
    expect(css).toContain(".px-4");
    expect(css).toContain(".shadow-xl");
    expect(css).toContain(".tracking-wide");
  });
});

describe.skipIf(ownToolchain() === null)("components left out", () => {
  it("are counted with the first reason when they neither render nor have markup", async () => {
    const root = makeTempDirSync("mokun-dropped-");
    writeTailwindLibrary(root, {
      "src/app.css": ".plain { color: red; }\n",
      "src/index.ts": `export { Button } from "./Button";\nexport { Hollow } from "./Hollow";\n`,
      "src/Hollow.tsx": `import * as React from "react";
export function Hollow({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}
`
    });
    const out = (await codeComponentFiles({
      root,
      render: browser([], ["Hollow"])
    }))!;
    expect(out.index.map((entry) => entry.id)).toEqual(["button"]);
    const dropped = out.warnings.find((warning) => warning.code === "code_components_dropped")!;
    expect(dropped.args).toEqual({
      count: 1,
      total: 2,
      detail: "not rendered: needs data it was not given"
    });
    expect(dropped.text).toBe(
      "1 of 2 components are left out: they neither rendered nor have markup to describe (not rendered: needs data it was not given)."
    );
  });
});
