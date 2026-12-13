import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { writeReactLibrary } from "../fixtures/react-library/build.js";
import { writeSvelteLibrary } from "../fixtures/svelte-library/build.js";
import { buildBundle, entrySource, ownToolchain, type BundleEntry } from "./bundle.js";
import { findComponents, type ComponentCandidate } from "./find.js";
import { describeMarkup } from "./html.js";
import { loadSvelteCompiler } from "./svelte.js";

const own = ownToolchain();
const ready = own !== null && loadSvelteCompiler() !== null;

function svelteRepo(extra: Record<string, string> = {}): string {
  const root = makeTempDirSync("mokun-svelte-library-");
  writeSvelteLibrary(root, extra);
  return root;
}

const entriesOf = (root: string, components: readonly ComponentCandidate[]): BundleEntry[] =>
  components.map((component) => ({
    key: component.name,
    file: path.join(root, component.file),
    exportName: "default",
    framework: component.framework
  }));

describe.skipIf(!ready)("Svelte components: finder and props", () => {
  it("finds the components a `svelte` package field and its barrel expose, by exported name, and leaves a private page out", async () => {
    const found = await findComponents(svelteRepo());
    const byName = new Map(found.components.map((component) => [component.name, component]));
    expect([...byName.keys()].sort()).toEqual(["Badge", "Button", "Card", "Fancy"]);
    expect([...byName.values()].every((c) => c.framework === "svelte" && c.exposed)).toBe(true);
    expect(byName.get("Button")?.exportedAs).toEqual(["default"]);
    expect(byName.get("Badge")?.fanIn).toBe(1);
  });

  it("names a component by the name its barrel gives, else by its file", async () => {
    const root = svelteRepo({
      "src/lib/index.ts": `export { default as Pill } from "./Badge.svelte";\n`,
      "src/lib/my-tag.svelte": `<span>tag</span>\n`
    });
    const names = (await findComponents(root)).components.map((component) => component.name);
    expect(names).toEqual(["Pill"]);
    const shared = svelteRepo({
      "src/lib/index.ts": `export const none = 1;\n`,
      "src/a/Page1.svelte": `<script>import MyTag from "../lib/my-tag.svelte";</script><MyTag />`,
      "src/a/Page2.svelte": `<script>import MyTag from "../lib/my-tag.svelte";</script><MyTag />`,
      "src/lib/my-tag.svelte": `<span>tag</span>\n`
    });
    const found = (await findComponents(shared)).components.map((c) => [c.name, c.exposed]);
    expect(found).toContainEqual(["MyTag", false]);
  });

  it("reads Svelte 5 props from $props() with TS types and defaults, and Svelte 4 props from export let", async () => {
    const found = await findComponents(svelteRepo());
    const button = found.components.find((component) => component.name === "Button")!;
    expect(button.props).toEqual([
      {
        name: "variant",
        type: '"solid" | "outline" | "ghost"',
        required: false,
        values: ["solid", "outline", "ghost"],
        default: '"solid"'
      },
      { name: "size", type: '"sm" | "lg"', required: true, values: ["sm", "lg"] },
      { name: "label", type: "string", required: false, default: '"Go"' },
      { name: "children", type: 'import("svelte").Snippet', required: false }
    ]);
    const badge = found.components.find((component) => component.name === "Badge")!;
    expect(badge.props).toEqual([
      {
        name: "tone",
        type: '"info" | "warn"',
        required: false,
        values: ["info", "warn"],
        default: '"info"'
      },
      { name: "count", type: "number", required: true }
    ]);
  });

  it("describes the template's markup like a React component's", async () => {
    const found = await findComponents(svelteRepo());
    const button = found.components.find((component) => component.name === "Button")!;
    expect(describeMarkup(button.markup, "Button")).toBe(
      '<button class="btn btn-">Button</button>'
    );
  });
});

describe.skipIf(!ready)("Svelte components: bundle", () => {
  it("resolves SvelteKit's $lib, bare and with a path, without its generated tsconfig", async () => {
    const root = svelteRepo({
      "src/lib/index.ts": `export { default as Crest } from "$lib/Crest.svelte";\nexport const tag = "crest";\n`,
      "src/lib/Crest.svelte": `<script>
  import { tag } from "$lib";
  import Badge from "$lib/Badge.svelte";
</script>
<b>{tag}<Badge count={1} /></b>
`
    });
    const { components, aliases } = await findComponents(root);
    const crest = components.filter((c) => c.name === "Crest");
    expect(crest.map((c) => c.exposed)).toEqual([true]);
    const bundle = await buildBundle(own!, root, entriesOf(root, crest), "Crest", aliases);
    expect([...bundle!.failed]).toEqual([]);
    expect(bundle!.inputs.get("Crest")).toContain("src/lib/Badge.svelte");
  });

  it("compiles for real, keeps scoped CSS in the stylesheet, records the files a component imports, and leaves a preprocessor component failed", async () => {
    const root = svelteRepo();
    const { components } = await findComponents(root);
    const bundle = await buildBundle(own!, root, entriesOf(root, components), "Moss");
    expect(bundle).not.toBeNull();
    expect([...bundle!.failed.keys()]).toEqual(["Fancy"]);
    expect(bundle!.failed.get("Fancy")).toMatch(/preprocessor/);
    expect(bundle!.css).toMatch(/\.btn\b/);
    expect(bundle!.css).toMatch(/svelte-/);
    expect(bundle!.inputs.get("Card")).toEqual(
      expect.arrayContaining([
        "src/lib/Card.svelte",
        "src/lib/Badge.svelte",
        "src/lib/counter.svelte.ts"
      ])
    );
    expect(bundle!.inputs.get("Card")![0]).toBe("src/lib/Card.svelte");
    expect(bundle!.js).toContain("Moss");
    expect(bundle!.js).not.toContain("createRoot");
  });

  it("uses Mokun's own svelte, never the codebase's copy", async () => {
    const root = svelteRepo({
      "node_modules/svelte/package.json": JSON.stringify({
        name: "svelte",
        version: "0.0.1",
        exports: { ".": "./index.js", "./internal/client": "./client.js" }
      }),
      "node_modules/svelte/index.js": `export const marker = "REPO_OWN_SVELTE_COPY";\n`,
      "node_modules/svelte/client.js": `export const marker = "REPO_OWN_SVELTE_COPY";\n`
    });
    const { components } = await findComponents(root);
    const bundle = await buildBundle(own!, root, entriesOf(root, components), "Moss");
    expect(bundle!.js).not.toContain("REPO_OWN_SVELTE_COPY");
    expect(bundle!.failed.has("Button")).toBe(false);
  });

  it("refuses a .svelte file outside the codebase before it reads it", async () => {
    const outer = makeTempDirSync("mokun-svelte-outer-");
    const root = path.join(outer, "repo");
    mkdirSync(path.join(outer, "elsewhere"), { recursive: true });
    writeFileSync(path.join(outer, "elsewhere", "Secret.svelte"), "<p>OUTSIDE_SECRET</p>\n");
    writeSvelteLibrary(root, {
      "src/lib/Leak.svelte": `<script>import Secret from "../../../elsewhere/Secret.svelte";</script><Secret />\n`,
      "src/lib/index.ts": `export { default as Button } from "./Button.svelte";\nexport { default as Leak } from "./Leak.svelte";\n`
    });
    const { components } = await findComponents(root);
    const bundle = await buildBundle(own!, root, entriesOf(root, components), "Moss");
    expect(bundle!.failed.get("Leak")).toMatch(/outside the source/);
    expect(bundle!.js).not.toContain("OUTSIDE_SECRET");
    expect(bundle!.failed.has("Button")).toBe(false);
  });

  it("leaves Svelte entries failed, and React ones building, when Mokun has no svelte", async () => {
    const root = svelteRepo({
      "src/lib/Plain.tsx": `export function Plain() { return <i>plain</i>; }\n`
    });
    const entries: BundleEntry[] = [
      ...entriesOf(root, (await findComponents(root)).components).filter((e) => e.key === "Button"),
      {
        key: "Plain",
        file: path.join(root, "src/lib/Plain.tsx"),
        exportName: "Plain",
        framework: "react"
      }
    ];
    const bundle = await buildBundle({ ...own!, svelte: null }, root, entries, "Moss");
    expect(bundle!.failed.get("Button")).toMatch(/svelte is not available/);
    expect(bundle!.failed.has("Plain")).toBe(false);
  });
});

describe("the entry module", () => {
  const react: BundleEntry = {
    key: "Button",
    file: "/work/Button.tsx",
    exportName: "Button",
    framework: "react"
  };

  it("is the React-only text, without any svelte import, when no entry is Svelte", () => {
    const source = entrySource([react]);
    expect(source).not.toMatch(/svelte/i);
    expect(source).toContain("export function mount(element, name, props)");
    expect(source.split("\n").slice(0, 3)).toEqual([
      'import * as React from "react";',
      'import { createRoot } from "react-dom/client";',
      'import { flushSync } from "react-dom";'
    ]);
  });

  it("passes the same esbuild options for a React-only build as before Svelte existed", async () => {
    let seen: Record<string, unknown> = {};
    const tool = {
      nodePaths: ["/tools/node_modules"],
      esbuild: {
        build: async (options: Record<string, unknown>) => {
          seen = options;
          return { outputFiles: [{ path: "x.js", text: "ok" }], metafile: { inputs: {} } };
        }
      }
    };
    await buildBundle(tool, "/work", [react], "Ns");
    expect(Object.keys(seen).sort()).toEqual(
      [
        "stdin",
        "bundle",
        "write",
        "format",
        "globalName",
        "platform",
        "target",
        "jsx",
        "minify",
        "legalComments",
        "outdir",
        "absWorkingDir",
        "nodePaths",
        "loader",
        "define",
        "metafile",
        "logLevel"
      ].sort()
    );
    expect(seen.nodePaths).toEqual(["/tools/node_modules"]);
  });

  it("dispatches a mixed repo's mount by component, and a Svelte-only one needs no React", () => {
    const svelte: BundleEntry = {
      ...react,
      key: "Moss",
      file: "/work/Moss.svelte",
      framework: "svelte"
    };
    const mixed = entrySource([react, svelte]);
    expect(mixed).toContain('const svelteKeys = new Set(["Moss"]);');
    expect(mixed).toContain("function mountReact(");
    const only = entrySource([svelte]);
    expect(only).not.toMatch(/react/i);
    expect(only).toContain("export const mount = mountSvelte;");
  });
});

describe.skipIf(!ready)("a repo with both frameworks", () => {
  it("builds one bundle holding both", async () => {
    const root = makeTempDirSync("mokun-mixed-library-");
    writeReactLibrary(root);
    writeSvelteLibrary(root, {
      "src/index.ts": `export { Button } from "./components/Button";\nexport { default as Moss } from "../src/lib/Badge.svelte";\n`
    });
    const found = await findComponents(root);
    const frameworks = new Set(found.components.map((component) => component.framework));
    expect(frameworks).toEqual(new Set(["react", "svelte"]));
    const entries = found.components.map((component) => ({
      key: `${component.name}${component.framework === "svelte" ? "Sv" : ""}`,
      file: path.join(root, component.file),
      exportName: component.exportedAs.includes(component.name) ? component.name : "default",
      framework: component.framework
    }));
    const bundle = await buildBundle(own!, root, entries, "Mixed");
    expect(bundle).not.toBeNull();
    expect([...bundle!.failed.keys()]).toEqual(["FancySv"]);
    expect(bundle!.js).toContain("Mixed");
    expect(bundle!.js).toContain("createRoot");
    expect(bundle!.js).toContain("createRawSnippet");
  });
});
