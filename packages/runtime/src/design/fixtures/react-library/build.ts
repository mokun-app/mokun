import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * An invented React component library ("Pebble UI") for the code-components
 * importer's tests: a package entry that re-exports through a barrel, a
 * wrapper-call component, a default export, a component only shared by import,
 * a page nothing imports, a component that cannot render without data, tests
 * and stories that must be left alone, and a token sheet with a failing text
 * pair. Structure only; none of it is real product code.
 */

const FILES: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify(
    {
      name: "@pebble/ui",
      version: "1.0.0",
      main: "./dist/index.js",
      exports: { ".": { import: "./dist/index.js", types: "./dist/index.d.ts" } }
    },
    null,
    2
  ),
  "tsconfig.json": `{
  // JSONC on purpose: comments and trailing commas are normal in a tsconfig
  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], }, "jsx": "react-jsx" },
}
`,
  "src/index.ts": `export { Button } from "./components/Button";
export * from "./components/Card";
export { default as Badge } from "./components/Badge";
export { Crashy } from "./components/Crashy";
export { Broken } from "./components/Broken";
`,
  "src/lib/cn.ts": `export const cn = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(" ");
`,
  "src/components/button.css": `.btn { display: inline-flex; padding: var(--space-2); border-radius: var(--radius); color: var(--ink); background: var(--paper); border: 1px solid var(--accent); }
.btn--outline { background: transparent; }
`,
  "src/components/Button.tsx": `import * as React from "react";
import { cn } from "@/lib/cn";
import { Spinner } from "../internal/Spinner";
import "./button.css";

export interface ButtonProps {
  variant?: "solid" | "outline" | "ghost";
  size?: "sm" | "lg";
  disabled?: boolean;
  children?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "solid", size, disabled, children }, ref) => (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      className={cn("btn", variant === "outline" && "btn--outline", size && "btn--" + size)}
      onClick={() => undefined}
    >
      <Spinner />
      {children}
    </button>
  )
);
`,
  "src/components/Card.tsx": `import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Spinner } from "@/internal/Spinner";

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={cn("card", \`card--padded\`)} data-kind="card">
      <h3 className="card__title">{title}</h3>
      <Spinner />
      <div className="card__body">{children}</div>
    </section>
  );
}

export const CardFooter = ({ children }: { children?: ReactNode }) => (
  <footer className="card__footer">{children}</footer>
);
`,
  "src/components/Badge.tsx": `export default function Badge({ tone }: { tone: "info" | "warn" }) {
  return <span className={"badge badge--" + tone} role="status">Badge</span>;
}
`,
  "src/components/Crashy.tsx": `export function Crashy({ data }: { data: { rows: string[] } }) {
  return (
    <ul className="rows">
      {data.rows.map((row) => <li key={row}>{row}</li>)}
    </ul>
  );
}
`,
  "src/components/Broken.tsx": `import { theme } from "./theme-that-is-missing";
export const Broken = () => <p className="broken">{theme.name}</p>;
`,
  "src/components/Button.test.tsx": `import { Button } from "./Button";
export const Probe = () => <Button>test only</Button>;
`,
  "src/components/Button.stories.tsx": `import { Button } from "./Button";
export const Story = () => <Button>story only</Button>;
`,
  "src/internal/Spinner.tsx": `export const Spinner = () => <i className="spinner" aria-hidden="true" />;
`,
  "src/pages/Home.tsx": `import { Card } from "../components/Card";
export function Home() {
  return <main className="home"><Card title="Welcome">hello</Card></main>;
}
`,
  "src/tokens.css": `:root {
  --paper: #ffffff;
  --ink: #1a1a1a;
  --muted: #a8a8a8;
  --accent: #2457d6;
  --radius: 6px;
  --space-2: 8px;
  --unused: #ff00ff;
}
@media (prefers-color-scheme: dark) {
  :root { --paper: #101010; --ink: #f2f2f2; }
}
.card__title { color: var(--muted); background: var(--paper); margin: var(--space-2); }
.badge { color: var(--accent); background: var(--paper); }
`
};

/** Write the library under `dir`. */
export function writeReactLibrary(dir: string): void {
  for (const [rel, content] of Object.entries(FILES)) {
    const abs = path.join(dir, ...rel.split("/"));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
}
