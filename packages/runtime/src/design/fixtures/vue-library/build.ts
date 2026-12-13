import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * An invented Vue 3 component library ("Fern Kit") with no React and no
 * Svelte in it: a `module` package field pointing at a barrel, a `<script
 * setup lang="ts">` button with type-based props and `withDefaults`, a badge
 * with the runtime object form, a card that imports a child component and a
 * helper, an Options API chip with scoped styles, a component whose props type
 * lives in another file, a private page nothing exposes, a component that
 * needs a SCSS preprocessor, and a token sheet. The codebase's own build
 * configs throw if they are ever run. Structure only; none of it is real
 * product code.
 */

const NEVER_RUN = `throw new Error("the codebase's own build config must never run");\n`;

const FILES: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify(
    {
      name: "@fern/kit",
      version: "1.0.0",
      module: "./src/lib/index.ts",
      exports: { ".": { import: "./src/lib/index.ts", types: "./dist/index.d.ts" } }
    },
    null,
    2
  ),
  "vue.config.js": NEVER_RUN,
  "vite.config.js": NEVER_RUN,
  "postcss.config.js": NEVER_RUN,
  "src/lib/index.ts": `export { default as Button } from "./Button.vue";
export { default as Badge } from "./Badge.vue";
export { default as Card } from "./Card.vue";
export { default as Chip } from "./Chip.vue";
export { default as Fancy } from "./Fancy.vue";
export { default as Typed } from "./Typed.vue";
`,
  "src/lib/tokens.css": `:root { --fern-ink: #1c2b22; --fern-paper: #f3f7ef; --fern-accent: #2f7d4a; }\n`,
  "src/lib/format.ts": `export const shout = (text: string): string => text.toUpperCase() + "!";\n`,
  "src/lib/types.ts": `export interface TypedProps {
  tone?: "calm" | "loud";
  label: string;
}
`,
  "src/lib/Button.vue": `<script setup lang="ts">
interface Props {
  variant?: "solid" | "outline" | "ghost";
  size: "sm" | "lg";
  label?: string;
}
const props = withDefaults(defineProps<Props>(), { variant: "solid", label: "Go" });
</script>

<template>
  <button :class="['btn', 'btn-' + props.variant]" :data-size="props.size" :aria-label="props.label" type="button">
    <slot />
  </button>
</template>

<style scoped>
.btn { display: inline-flex; padding: 0.5rem 1rem; color: var(--fern-ink); background: var(--fern-paper); border: 1px solid var(--fern-accent); }
.btn-outline { background: transparent; }
</style>
`,
  "src/lib/Badge.vue": `<script setup>
defineProps({
  tone: { type: String, default: "info" },
  count: { type: Number, required: true }
});
</script>

<template>
  <span class="badge" :class="'badge-' + tone">{{ count }}</span>
</template>

<style>
.badge { border-radius: 999px; padding: 0 0.5rem; background: var(--fern-accent); color: var(--fern-paper); }
</style>
`,
  "src/lib/Card.vue": `<script setup lang="ts">
import Badge from "./Badge.vue";
import { shout } from "./format";
const { title = "Untitled" } = defineProps<{ title?: string }>();
</script>

<template>
  <article class="card"><h3>{{ shout(title) }}</h3><Badge :count="2" /></article>
</template>

<style scoped>
.card { border: 1px solid var(--fern-ink); padding: 1rem; }
</style>
`,
  "src/lib/Chip.vue": `<script lang="ts">
import { defineComponent, type PropType } from "vue";
export default defineComponent({
  name: "fern-chip",
  props: {
    tone: { type: String as PropType<"calm" | "loud">, default: "calm" },
    count: Number
  }
});
</script>

<template>
  <em class="chip" :class="'chip-' + tone"><slot /></em>
</template>

<style scoped>
.chip { font-style: normal; color: var(--fern-accent); }
</style>
`,
  "src/lib/Typed.vue": `<script setup lang="ts">
import type { TypedProps } from "./types";
defineProps<TypedProps>();
</script>

<template>
  <p class="typed"><slot /></p>
</template>
`,
  "src/lib/Fancy.vue": `<script setup>
defineProps({ label: String });
</script>

<template>
  <p class="fancy">{{ label }}</p>
</template>

<style lang="scss">
$accent: #2f7d4a;
.fancy { color: $accent; }
</style>
`,
  "src/pages/Private.vue": `<script setup>
defineProps({ name: { type: String, default: "x" } });
</script>

<template>
  <main><h1>{{ name }}</h1></main>
</template>
`
};

/** Writes the library under `root`. */
export function writeVueLibrary(root: string, extra: Readonly<Record<string, string>> = {}): void {
  for (const [rel, text] of Object.entries({ ...FILES, ...extra })) {
    const target = path.join(root, ...rel.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}
