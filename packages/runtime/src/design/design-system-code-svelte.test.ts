import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { ownToolchain } from "./code-components/bundle.js";
import { loadSvelteCompiler } from "./code-components/svelte.js";
import type { RenderInput, RenderedComponent } from "./code-components/render.js";
import { codeComponentFiles } from "./design-system-code-components.js";
import { resyncCodeComponents } from "./design-system-code-resync.js";
import { writeSvelteLibrary } from "./fixtures/svelte-library/build.js";

const own = ownToolchain();
const ready = own !== null && loadSvelteCompiler() !== null;
const text = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

/** The browser is faked (every requested component renders one element per variant); the bundler is the real one. */
const browser =
  (asked: string[][] = []) =>
  async (input: RenderInput): Promise<Map<string, RenderedComponent>> => {
    asked.push(input.requests.map((request) => request.key));
    return new Map(
      input.requests.map((request) => [
        request.key,
        {
          variants: request.variants.map((variant) => ({
            label: variant.label,
            html: `<div class="${request.key.toLowerCase()}">${JSON.stringify(variant.props)}</div>`
          })),
          picture: new Uint8Array([1, 2, 3])
        }
      ])
    );
  };

describe.skipIf(!ready)("a Svelte codebase with no React in it, through codeComponentFiles", () => {
  it("finds, bundles, renders and documents its components", async () => {
    const root = makeTempDirSync("mokun-svelte-only-");
    writeSvelteLibrary(root);
    const out = (await codeComponentFiles({ root, render: browser() }))!;
    const byId = new Map(out.index.map((entry) => [entry.id, entry]));
    expect([...byId.keys()].sort()).toEqual(["badge", "button", "card", "fancy"]);

    // The bundle is real: Svelte's runtime and the scoped styles, no React.
    const js = text(out.files.get("components/bundle.js"));
    expect(out.namespace).toBe("MossKit");
    expect(js).toContain("MossKit");
    expect(js).not.toContain("createRoot");
    expect(text(out.files.get("components/bundle.css"))).toMatch(/\.btn\b/);

    // Rendered ones carry the render note and picture; the one needing SCSS stays described, with the reason.
    expect(byId.get("button")!.notes[0]).toMatch(/rendered from the source/);
    expect(byId.get("button")!.picture).toBe("components/button.png");
    expect(byId.get("fancy")!.notes.join(" ")).toMatch(
      /described from the source[\s\S]*preprocessor/
    );
    expect(text(out.files.get("components/fancy.html"))).toContain(
      '<p class="fancy" data-component="fancy">label</p>'
    );
    expect(out.files.has("components/fancy.png")).toBe(false);

    // One variant per union value, children as text, a required prop given a value by its type.
    expect(text(out.files.get("components/button.html"))).toContain(
      'data-variant="variant=outline"'
    );
    const readme = text(out.files.get("components/button.md"));
    expect(readme).toContain("Source: `src/lib/Button.svelte`, export `default`.");
    expect(readme).toContain('window.MossKit.mount(element, "Button"');
    expect(out.readme).toContain("# Svelte components of");
    expect(out.readme).toContain("It carries its own Svelte.");

    // Types come from the props the sources declare.
    const declarations = text(out.files.get("components/bundle.d.ts"));
    expect(declarations).toContain('variant?: "solid" | "outline" | "ghost";');
    expect(declarations).toContain("count: number;");
    expect(declarations).not.toContain("Fancy");

    // Stale tracking: the files a component imports are recorded with their hashes.
    const card = byId.get("card")!;
    expect(card.source).toBe("src/lib/Card.svelte");
    expect((card.inputs ?? []).map((input) => input.file)).toEqual(
      expect.arrayContaining([
        "src/lib/Card.svelte",
        "src/lib/Badge.svelte",
        "src/lib/counter.svelte.ts"
      ])
    );
    expect(out.warnings.map((warning) => warning.code)).toContain("code_components_described");
  });

  it("rebuilds only the component whose imported child changed", async () => {
    const root = makeTempDirSync("mokun-svelte-resync-");
    writeSvelteLibrary(root);
    const first = (await codeComponentFiles({ root, render: browser() }))!;
    const systemDir = path.join(makeTempDirSync("mokun-svelte-design-"), "design-system");
    for (const [rel, bytes] of first.files) {
      const target = path.join(systemDir, ...rel.split("/"));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    }
    const badge = path.join(root, "src/lib/Badge.svelte");
    writeFileSync(badge, `${readFileSync(badge, "utf8")}\n<!-- changed -->\n`);
    const asked: string[][] = [];
    const result = await resyncCodeComponents({
      systemDir,
      roots: [root],
      hashes: {},
      pending: [],
      limit: 10,
      render: browser(asked)
    });
    expect(result.changed.sort()).toEqual(["badge", "card"]);
    expect(result.rebuilt.sort()).toEqual(["badge", "card"]);
    expect(asked.flat().sort()).toEqual(["Badge", "Card"]);
  });

  it("keeps Svelte components described, and React ones rendered, when Mokun has no svelte", async () => {
    const root = makeTempDirSync("mokun-svelte-none-");
    writeSvelteLibrary(root, {
      "src/lib/index.ts": `export { default as Button } from "./Button.svelte";\nexport { Plain } from "./Plain";\n`,
      "src/lib/Plain.tsx": `export function Plain() { return <i className="plain">plain</i>; }\n`
    });
    const out = (await codeComponentFiles({
      root,
      toolchain: { ...own!, svelte: null },
      render: browser()
    }))!;
    const byId = new Map(out.index.map((entry) => [entry.id, entry]));
    expect(byId.get("button")!.notes.join(" ")).toMatch(/described[\s\S]*svelte is not available/);
    expect(byId.get("plain")!.notes[0]).toMatch(/rendered from the source/);
    expect(out.readme).toContain("# React and Svelte components of");
  });
});
