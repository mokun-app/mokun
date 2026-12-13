import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { writeReactLibrary } from "../fixtures/react-library/build.js";
import { writeSvelteLibrary } from "../fixtures/svelte-library/build.js";
import { writeVueLibrary } from "../fixtures/vue-library/build.js";
import { buildBundle, entrySource, ownToolchain, type BundleEntry } from "./bundle.js";
import { findComponents, type ComponentCandidate } from "./find.js";
import { describeMarkup } from "./html.js";
import { loadSvelteCompiler } from "./svelte.js";
import { loadVueCompiler } from "./vue.js";

const own = ownToolchain();
const ready = own !== null && loadVueCompiler() !== null;

function vueRepo(extra: Record<string, string> = {}): string {
  const root = makeTempDirSync("mokun-vue-library-");
  writeVueLibrary(root, extra);
  return root;
}

const entriesOf = (root: string, components: readonly ComponentCandidate[]): BundleEntry[] =>
  components.map((component) => ({
    key: component.name,
    file: path.join(root, component.file),
    exportName: "default",
    framework: component.framework
  }));

const propsOf = async (root: string, name: string) =>
  (await findComponents(root)).components.find((component) => component.name === name)?.props;

describe.skipIf(!ready)("Vue components: finder", () => {
  it("finds what a package entry and its barrel expose, by exported name, and leaves a private page out", async () => {
    const found = await findComponents(vueRepo());
    const byName = new Map(found.components.map((component) => [component.name, component]));
    expect([...byName.keys()].sort()).toEqual([
      "Badge",
      "Button",
      "Card",
      "Chip",
      "Fancy",
      "Typed"
    ]);
    expect([...byName.values()].every((c) => c.framework === "vue" && c.exposed)).toBe(true);
    expect(byName.get("Button")?.exportedAs).toEqual(["default"]);
    expect(byName.get("Badge")?.fanIn).toBe(1);
  });

  it("names a component by the name its barrel gives, else its declared name, else its file", async () => {
    const root = vueRepo({
      "src/lib/index.ts": `export { default as Pill } from "./Badge.vue";\n`,
      "src/lib/my-tag.vue": `<template><span>tag</span></template>\n`
    });
    expect((await findComponents(root)).components.map((c) => c.name)).toEqual(["Pill"]);
    const shared = vueRepo({
      "src/lib/index.ts": `export const none = 1;\n`,
      "src/a/Page1.vue": `<script setup>import MyTag from "../lib/my-tag.vue";</script><template><MyTag /></template>`,
      "src/a/Page2.vue": `<script setup>import MyTag from "../lib/my-tag.vue";</script><template><MyTag /></template>`,
      "src/lib/my-tag.vue": `<template><span>tag</span></template>\n`,
      "src/lib/plain.vue": `<script setup>defineOptions({ name: "fern-label" });</script><template><b>x</b></template>\n`,
      "src/a/Page3.vue": `<script setup>import P from "../lib/plain.vue";</script><template><P /></template>`,
      "src/a/Page4.vue": `<script setup>import P from "../lib/plain.vue";</script><template><P /></template>`
    });
    const found = (await findComponents(shared)).components.map((c) => [c.name, c.exposed]);
    expect(found).toContainEqual(["MyTag", false]);
    expect(found).toContainEqual(["FernLabel", false]);
  });

  it("finds what a barrel imports first and exports by name", async () => {
    const root = vueRepo({
      "src/lib/index.ts": `import Pill from "./Badge.vue";\nimport { default as Tag } from "./my-tag.vue";\nexport { Pill, Tag as Label };\n`,
      "src/lib/my-tag.vue": `<template><span>tag</span></template>\n`
    });
    const found = (await findComponents(root)).components.map((c) => [c.name, c.exposed]);
    expect(found).toContainEqual(["Pill", true]);
    expect(found).toContainEqual(["Label", true]);
  });

  it("finds a library through a package entry alone, without a barrel", async () => {
    const root = makeTempDirSync("mokun-vue-entry-");
    writeVueLibrary(root, {
      "package.json": JSON.stringify({ name: "solo", module: "./src/Solo.vue" }),
      "src/Solo.vue": `<template><i class="solo">solo</i></template>\n`
    });
    const found = await findComponents(root);
    expect(found.components.map((c) => [c.name, c.exposed])).toContainEqual(["Solo", true]);
  });
});

describe.skipIf(!ready)("Vue components: props and markup", () => {
  it("reads type-based props with a union and withDefaults", async () => {
    expect(await propsOf(vueRepo(), "Button")).toEqual([
      {
        name: "variant",
        type: '"solid" | "outline" | "ghost"',
        required: false,
        values: ["solid", "outline", "ghost"],
        default: '"solid"'
      },
      { name: "size", type: '"sm" | "lg"', required: true, values: ["sm", "lg"] },
      { name: "label", type: "string", required: false, default: '"Go"' }
    ]);
  });

  it("reads destructured defaults, the runtime object form and the array form", async () => {
    const root = vueRepo({
      "src/lib/index.ts": `export { default as Card } from "./Card.vue";\nexport { default as Badge } from "./Badge.vue";\nexport { default as Tags } from "./Tags.vue";\nexport { default as Sized } from "./Sized.vue";\n`,
      "src/lib/Tags.vue": `<script setup>defineProps(["first", "second"]);</script><template><i /></template>\n`,
      "src/lib/Sized.vue": `<script setup lang="ts">
import type { PropType } from "vue";
defineProps({ size: { type: String as PropType<"sm" | "lg">, required: true }, ids: Array, ok: [Boolean, String] });
</script>
<template><i class="sized" /></template>
`
    });
    expect(await propsOf(root, "Card")).toEqual([
      { name: "title", type: "string", required: false, default: '"Untitled"' }
    ]);
    expect(await propsOf(root, "Badge")).toEqual([
      { name: "tone", type: "string", required: false, default: '"info"' },
      { name: "count", type: "number", required: true }
    ]);
    expect(await propsOf(root, "Tags")).toEqual([
      { name: "first", required: false },
      { name: "second", required: false }
    ]);
    expect(await propsOf(root, "Sized")).toEqual([
      { name: "size", type: '"sm" | "lg"', required: true, values: ["sm", "lg"] },
      { name: "ids", type: "unknown[]", required: false },
      { name: "ok", type: "boolean | string", required: false }
    ]);
  });

  it("reads the Options API props and their literal unions, and an interface of the same file", async () => {
    expect(await propsOf(vueRepo(), "Chip")).toEqual([
      {
        name: "tone",
        type: '"calm" | "loud"',
        required: false,
        values: ["calm", "loud"],
        default: '"calm"'
      },
      { name: "count", type: "number", required: false }
    ]);
    const root = vueRepo({
      "src/lib/index.ts": `export { default as Alias } from "./Alias.vue";\n`,
      "src/lib/Alias.vue": `<script setup lang="ts">
type Tone = "warm" | "cold";
export interface Base { id: string }
type Props = Base & { tone: Tone };
defineProps<Props>();
</script>
<template><i class="alias" /></template>
`
    });
    expect(await propsOf(root, "Alias")).toEqual([
      { name: "id", type: "string", required: true },
      { name: "tone", type: "Tone", required: true, values: ["warm", "cold"] }
    ]);
  });

  it("describes the template's markup like a React component's", async () => {
    const found = await findComponents(vueRepo());
    const button = found.components.find((component) => component.name === "Button")!;
    expect(describeMarkup(button.markup, "Button")).toBe('<button type="button">Button</button>');
    const root = vueRepo({
      "src/lib/index.ts": `export { default as Flow } from "./Flow.vue";\n`,
      "src/lib/Flow.vue": `<template>
  <ul class="flow" @click="go">
    <li v-for="n in items" :key="n"><b>{{ n }}</b></li>
    <template v-if="ok"><li class="yes">yes</li></template>
    <li v-else class="no">no</li>
    <Child><slot name="extra" /></Child>
  </ul>
</template>
`
    });
    const flow = (await findComponents(root)).components[0]!;
    expect(describeMarkup(flow.markup, "Flow")).toBe(
      '<ul class="flow"><li><b>n</b></li><li class="yes">yes</li>extra</ul>'
    );
  });
});

describe.skipIf(!ready)("Vue components: bundle", () => {
  it("builds a component behind tsconfig.app.json aliases whose prop types sit in a folder and behind an alias", async () => {
    const root = vueRepo({
      "tsconfig.json": JSON.stringify({ references: [{ path: "./tsconfig.app.json" }], files: [] }),
      "tsconfig.app.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
      "src/lib/index.ts": `export { default as Fern } from "@/lib/Fern.vue";\n`,
      "src/lib/shared/index.ts": `export interface Tone { tone?: "calm" | "loud" }\n`,
      "src/lib/sizes.ts": `export interface Size { size?: "sm" | "lg" }\n`,
      "src/lib/Fern.vue": `<script setup lang="ts">
import type { Tone } from "./shared";
import type { Size } from "@/lib/sizes";
import Badge from "@/lib/Badge.vue";
interface Props extends Tone, Size { label?: string }
const props = defineProps<Props>();
</script>
<template><i :class="props.tone"><Badge :count="1" />{{ props.label }}</i></template>
`
    });
    const { components, aliases } = await findComponents(root);
    expect(components.map((c) => [c.name, c.exposed])).toContainEqual(["Fern", true]);
    const fern = components.filter((c) => c.name === "Fern");
    const bundle = await buildBundle(own!, root, entriesOf(root, fern), "Fern", aliases);
    expect([...bundle!.failed]).toEqual([]);
    expect(bundle!.inputs.get("Fern")).toContain("src/lib/Badge.vue");
  });

  it("compiles for real: scoped CSS carries the data-v attribute of the compiled markup, child files are inputs, a SCSS component fails while neighbors bundle", async () => {
    const root = vueRepo();
    const { components } = await findComponents(root);
    const bundle = await buildBundle(own!, root, entriesOf(root, components), "Fern");
    expect(bundle).not.toBeNull();
    expect([...bundle!.failed]).toEqual([["Fancy", 'needs a preprocessor (lang="scss")']]);
    const scope = /\.btn\[(data-v-[0-9a-f]+)\]/.exec(bundle!.css)?.[1];
    expect(scope).toBeDefined();
    expect(bundle!.js).toContain(scope!);
    expect(bundle!.css).toMatch(/\.badge\{/);
    expect(bundle!.css).not.toMatch(/\.badge\[/);
    expect(bundle!.inputs.get("Card")).toEqual([
      "src/lib/Card.vue",
      "src/lib/Badge.vue",
      "src/lib/format.ts"
    ]);
    expect(bundle!.js).toContain("Fern");
    expect(bundle!.js).not.toContain("createRoot");
    expect(bundle!.js).not.toContain("createRawSnippet");
  });

  it("uses Mokun's own vue, never the codebase's copy, and never runs its configs", async () => {
    const root = vueRepo({
      "node_modules/vue/package.json": JSON.stringify({
        name: "vue",
        version: "0.0.1",
        exports: { ".": "./index.js" }
      }),
      "node_modules/vue/index.js": `export const REPO_OWN_VUE_COPY = 1;\n`
    });
    const { components } = await findComponents(root);
    const bundle = await buildBundle(own!, root, entriesOf(root, components), "Fern");
    expect(bundle!.js).not.toContain("REPO_OWN_VUE_COPY");
    expect(bundle!.failed.has("Button")).toBe(false);
    expect(bundle!.failed.has("Chip")).toBe(false);
  });

  it("fails what needs a preprocessor, an external block or CSS modules, with the reason", async () => {
    const root = vueRepo({
      "src/lib/index.ts": `export { default as Pug } from "./Pug.vue";\nexport { default as Coffee } from "./Coffee.vue";\nexport { default as Linked } from "./Linked.vue";\nexport { default as Modular } from "./Modular.vue";\nexport { default as Fine } from "./Badge.vue";\n`,
      "src/lib/Pug.vue": `<template lang="pug">\np.x hi\n</template>\n`,
      "src/lib/Coffee.vue": `<script lang="coffee">\nx = 1\n</script>\n<template><i /></template>\n`,
      "src/lib/Linked.vue": `<template><i /></template>\n<style src="./tokens.css"></style>\n`,
      "src/lib/Modular.vue": `<template><i :class="$style.a" /></template>\n<style module>.a { color: red }</style>\n`
    });
    const { components } = await findComponents(root);
    const bundle = await buildBundle(own!, root, entriesOf(root, components), "Fern");
    expect(bundle!.failed.get("Pug")).toBe('needs a preprocessor (lang="pug")');
    expect(bundle!.failed.get("Coffee")).toBe('needs a preprocessor (lang="coffee")');
    expect(bundle!.failed.get("Linked")).toMatch(/external block/);
    expect(bundle!.failed.get("Modular")).toMatch(/CSS modules/);
    expect(bundle!.failed.has("Fine")).toBe(false);
  });

  it("resolves a prop type imported from a relative file inside the source, and refuses one outside", async () => {
    const outer = makeTempDirSync("mokun-vue-outer-");
    const root = path.join(outer, "repo");
    mkdirSync(path.join(outer, "elsewhere"), { recursive: true });
    writeFileSync(
      path.join(outer, "elsewhere", "secret.ts"),
      `export interface Secret { OUTSIDE_SECRET: string }\n`
    );
    writeFileSync(
      path.join(outer, "elsewhere", "Secret.vue"),
      "<template><p>OUTSIDE_SECRET</p></template>\n"
    );
    writeVueLibrary(root, {
      "src/lib/Leak.vue": `<script setup lang="ts">import type { Secret } from "../../../elsewhere/secret";\ndefineProps<Secret>();</script><template><i /></template>\n`,
      "src/lib/Peek.vue": `<script setup>import Secret from "../../../elsewhere/Secret.vue";</script><template><Secret /></template>\n`,
      "src/lib/index.ts": `export { default as Button } from "./Button.vue";\nexport { default as Typed } from "./Typed.vue";\nexport { default as Leak } from "./Leak.vue";\nexport { default as Peek } from "./Peek.vue";\n`
    });
    const { components } = await findComponents(root);
    const bundle = await buildBundle(own!, root, entriesOf(root, components), "Fern");
    expect(bundle!.failed.has("Typed")).toBe(false);
    expect(bundle!.failed.has("Button")).toBe(false);
    expect(bundle!.failed.has("Leak")).toBe(true);
    expect(bundle!.failed.get("Peek")).toMatch(/outside the source/);
    expect(bundle!.js).not.toContain("OUTSIDE_SECRET");
  });

  it("leaves Vue entries failed, and React ones building, when Mokun has no vue", async () => {
    const root = vueRepo({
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
    const bundle = await buildBundle({ ...own!, vue: null }, root, entries, "Fern");
    expect(bundle!.failed.get("Button")).toMatch(/vue is not available/);
    expect(bundle!.failed.has("Plain")).toBe(false);
  });
});

describe("the entry module with Vue", () => {
  const entry = (framework: BundleEntry["framework"], key: string): BundleEntry => ({
    key,
    file: `/work/${key}`,
    exportName: "default",
    framework
  });

  it("holds only Vue's runtime for a Vue-only build, and only React's for a React-only one", () => {
    const only = entrySource([entry("vue", "Fern")]);
    expect(only).not.toMatch(/react|svelte/i);
    expect(only).toContain("export const mount = mountVue;");
    expect(entrySource([entry("react", "Btn")])).not.toMatch(/vue/i);
    expect(entrySource([entry("svelte", "Moss")])).not.toMatch(/vue/i);
  });

  it("dispatches a three-framework repo's mount by component", () => {
    const all = entrySource([entry("react", "R"), entry("svelte", "S"), entry("vue", "V")]);
    expect(all).toContain('const svelteKeys = new Set(["S"]);');
    expect(all).toContain('const vueKeys = new Set(["V"]);');
    expect(all).toContain(
      "return svelteKeys.has(name) ? mountSvelte(element, name, props) : vueKeys.has(name) ? mountVue(element, name, props) : mountReact(element, name, props);"
    );
  });
});

describe.skipIf(!ready || loadSvelteCompiler() === null)("a repo with all three frameworks", () => {
  it("builds one bundle holding all three", async () => {
    const root = makeTempDirSync("mokun-three-library-");
    writeReactLibrary(root);
    writeSvelteLibrary(path.join(root, "svelte-kit"));
    writeVueLibrary(path.join(root, "vue-kit"));
    const found = await findComponents(root);
    expect(new Set(found.components.map((component) => component.framework))).toEqual(
      new Set(["react", "svelte", "vue"])
    );
    const entries = found.components.map((component) => ({
      key: `${component.name}${component.framework}`,
      file: path.join(root, component.file),
      exportName: component.exportedAs.includes(component.name) ? component.name : "default",
      framework: component.framework
    }));
    const bundle = await buildBundle(own!, root, entries, "Three");
    expect(bundle).not.toBeNull();
    expect([...bundle!.failed.keys()].sort()).toEqual(["Brokenreact", "Fancysvelte", "Fancyvue"]);
    expect(bundle!.js).toContain("createRoot");
    expect(bundle!.js).toContain("createRawSnippet");
    expect(bundle!.js).toContain("data-v-");
  });
});
