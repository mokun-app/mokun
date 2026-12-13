import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * An invented Svelte component library ("Moss Kit") with no React in it: a
 * `svelte` package field pointing at a barrel, a Svelte 5 button with TS props
 * and a snippet child, a Svelte 4 badge with `export let`, a card that imports
 * a child component and a rune module, a private page nothing exposes, a
 * component that needs a SCSS preprocessor and a token sheet. Structure only;
 * none of it is real product code.
 */

const FILES: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify(
    {
      name: "@moss/kit",
      version: "1.0.0",
      svelte: "./src/lib/index.ts",
      exports: { ".": { svelte: "./src/lib/index.ts", types: "./dist/index.d.ts" } }
    },
    null,
    2
  ),
  "svelte.config.js": `throw new Error("the codebase's own svelte config must never run");\n`,
  "src/lib/index.ts": `export { default as Button } from "./Button.svelte";
export { default as Badge } from "./Badge.svelte";
export { default as Card } from "./Card.svelte";
export { default as Fancy } from "./Fancy.svelte";
`,
  "src/lib/tokens.css": `:root { --moss-ink: #1b2a1f; --moss-paper: #f4f7ee; --moss-accent: #3f7d3c; }\n`,
  "src/lib/counter.svelte.ts": `export function makeCounter(start: number) {
  let value = $state(start);
  return { get value() { return value; } };
}
`,
  "src/lib/Button.svelte": `<script lang="ts">
  interface Props {
    variant?: "solid" | "outline" | "ghost";
    size: "sm" | "lg";
    label?: string;
    children?: import("svelte").Snippet;
  }
  let { variant = "solid", size, label = "Go", children }: Props = $props();
</script>

<button class="btn btn-{variant}" data-size={size} aria-label={label}>
  {@render children?.()}
</button>

<style>
  .btn { display: inline-flex; padding: 0.5rem 1rem; color: var(--moss-ink); background: var(--moss-paper); border: 1px solid var(--moss-accent); }
  .btn-outline { background: transparent; }
</style>
`,
  "src/lib/Badge.svelte": `<script lang="ts">
  export let tone: "info" | "warn" = "info";
  export let count: number;
</script>

<span class="badge badge-{tone}">{count}</span>

<style>
  .badge { border-radius: 999px; padding: 0 0.5rem; background: var(--moss-accent); color: var(--moss-paper); }
</style>
`,
  "src/lib/Card.svelte": `<script lang="ts">
  import Badge from "./Badge.svelte";
  import { makeCounter } from "./counter.svelte";
  export let title: string;
  const counter = makeCounter(2);
</script>

<article class="card"><h3>{title}</h3><Badge count={counter.value} /></article>

<style>
  .card { border: 1px solid var(--moss-ink); padding: 1rem; }
</style>
`,
  "src/lib/Fancy.svelte": `<script lang="ts">
  export let label: string;
</script>

<p class="fancy">{label}</p>

<style lang="scss">
  $accent: #3f7d3c;
  .fancy { color: $accent; }
</style>
`,
  "src/routes/Private.svelte": `<script>
  export let name = "x";
</script>

<main><h1>{name}</h1></main>
`
};

/** Writes the library under `root`. */
export function writeSvelteLibrary(
  root: string,
  extra: Readonly<Record<string, string>> = {}
): void {
  for (const [rel, text] of Object.entries({ ...FILES, ...extra })) {
    const target = path.join(root, ...rel.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}
