import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { ownToolchain } from "./code-components/bundle.js";
import type { RenderInput, RenderedComponent } from "./code-components/render.js";
import { loadVueCompiler } from "./code-components/vue.js";
import { codeComponentFiles } from "./design-system-code-components.js";
import { resyncCodeComponents } from "./design-system-code-resync.js";
import { writeVueLibrary } from "./fixtures/vue-library/build.js";

const own = ownToolchain();
const ready = own !== null && loadVueCompiler() !== null;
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

describe.skipIf(!ready)("a Vue codebase with no React in it, through codeComponentFiles", () => {
  it("finds, bundles, renders and documents its components", async () => {
    const root = makeTempDirSync("mokun-vue-only-");
    writeVueLibrary(root);
    const out = (await codeComponentFiles({ root, render: browser() }))!;
    const byId = new Map(out.index.map((entry) => [entry.id, entry]));
    expect([...byId.keys()].sort()).toEqual(["badge", "button", "card", "chip", "fancy", "typed"]);

    // The bundle is real: Vue's runtime and the scoped styles, no React.
    const js = text(out.files.get("components/bundle.js"));
    expect(out.namespace).toBe("FernKit");
    expect(js).toContain("FernKit");
    expect(js).not.toContain("createRoot");
    expect(text(out.files.get("components/bundle.css"))).toMatch(/\.btn\[data-v-/);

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

    // One variant per union value, a required prop given a value by its type.
    expect(text(out.files.get("components/button.html"))).toContain(
      'data-variant="variant=outline"'
    );
    const readme = text(out.files.get("components/button.md"));
    expect(readme).toContain("Source: `src/lib/Button.vue`, export `default`.");
    expect(readme).toContain('window.FernKit.mount(element, "Button"');
    expect(out.readme).toContain("# Vue components of");
    expect(out.readme).toContain("It carries its own Vue.");
    expect(out.readme).toContain("`.svelte` / `.vue` files");

    // Types come from the props the sources declare.
    const declarations = text(out.files.get("components/bundle.d.ts"));
    expect(declarations).toContain('variant?: "solid" | "outline" | "ghost";');
    expect(declarations).toContain("count: number;");
    expect(declarations).not.toContain("Fancy");
    expect(out.warnings.map((warning) => warning.code)).toContain("code_components_described");
  });

  it("records the files a component was built from, and rebuilds only what a changed child touches", async () => {
    const root = makeTempDirSync("mokun-vue-resync-");
    writeVueLibrary(root);
    const first = (await codeComponentFiles({ root, render: browser() }))!;
    const card = first.index.find((entry) => entry.id === "card")!;
    expect((card.inputs ?? []).map((input) => input.file)).toEqual(
      expect.arrayContaining(["src/lib/Card.vue", "src/lib/Badge.vue", "src/lib/format.ts"])
    );
    const systemDir = path.join(makeTempDirSync("mokun-vue-design-"), "design-system");
    for (const [rel, bytes] of first.files) {
      const target = path.join(systemDir, ...rel.split("/"));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    }
    const badge = path.join(root, "src/lib/Badge.vue");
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

  it("keeps Vue components described, and React ones rendered, when Mokun has no vue", async () => {
    const root = makeTempDirSync("mokun-vue-none-");
    writeVueLibrary(root, {
      "src/lib/index.ts": `export { default as Button } from "./Button.vue";\nexport { Plain } from "./Plain";\n`,
      "src/lib/Plain.tsx": `export function Plain() { return <i className="plain">plain</i>; }\n`
    });
    const out = (await codeComponentFiles({
      root,
      toolchain: { ...own!, vue: null },
      render: browser()
    }))!;
    const byId = new Map(out.index.map((entry) => [entry.id, entry]));
    expect(byId.get("button")!.notes.join(" ")).toMatch(/described[\s\S]*vue is not available/);
    expect(byId.get("plain")!.notes[0]).toMatch(/rendered from the source/);
    expect(out.readme).toContain("# React and Vue components of");
  });
});
