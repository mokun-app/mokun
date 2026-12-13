import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * An invented Tailwind v4 codebase ("Dusk UI"): a React button and a Svelte tag
 * styled only with utility classes (one in a plain string, one in a template
 * literal), an entry sheet with a custom `@theme` color, a `@plugin` and a
 * `@config` whose files throw when run, a utility that only a comment and an
 * unused file mention. Structure only; none of it is real product code.
 */

const NEVER_RUN = `throw new Error("the codebase's own Tailwind plugin or config must never run");\n`;

export const TAILWIND_FILES: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify(
    { name: "@dusk/ui", version: "1.0.0", svelte: "./src/index.ts" },
    null,
    2
  ),
  "src/index.ts": `export { Button } from "./Button";
export { default as Tag } from "./Tag.svelte";
`,
  "src/app.css": `@import "tailwindcss";
@plugin "./plugins/never-run.js";
@config "../tailwind.config.js";
@theme {
  --color-brand-700: #1d4ed8;
}
`,
  "src/plugins/never-run.js": NEVER_RUN,
  "tailwind.config.js": NEVER_RUN,
  "src/Button.tsx": `import * as React from "react";

export interface ButtonProps {
  size?: "sm" | "lg";
  children?: React.ReactNode;
}

// The class text-fuchsia-950 appears here in a comment only.
export function Button({ size = "sm", children }: ButtonProps) {
  return (
    <button type="button" className="inline-flex items-center px-4 bg-brand-700">
      <span className={\`rounded-lg \${size === "lg" ? "shadow-xl" : "shadow-sm"} text-white\`}>
        {children}
      </span>
    </button>
  );
}
`,
  "src/Tag.svelte": `<script lang="ts">
  let { tone = "info", label = "Tag" }: { tone?: "info" | "warn"; label?: string } = $props();
</script>

<span class="inline-block uppercase bg-brand-700 {tone === 'warn' ? 'ring-2' : 'ring-0'}">
  <i class={\`italic \${tone === "warn" ? "tracking-wide" : "tracking-tight"} border-b-4\`}>{label}</i>
</span>
`,
  "src/unused.tsx": `export const unused = "text-fuchsia-950 bg-brand-700";\n`
};

/** Write the codebase under `dir`; `overrides` replace or add files. */
export function writeTailwindLibrary(dir: string, overrides: Record<string, string> = {}): void {
  for (const [rel, content] of Object.entries({ ...TAILWIND_FILES, ...overrides })) {
    const abs = path.join(dir, ...rel.split("/"));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
}
