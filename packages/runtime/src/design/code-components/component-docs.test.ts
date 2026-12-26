import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { codeComponentFiles } from "../design-system-code-components.js";
import { componentListingLines } from "../design-system-component-listing.js";
import { readDesignSystemComponents } from "../design-system-component-summary.js";
import { writeReactLibrary } from "../fixtures/react-library/build.js";
import { ownToolchain } from "./bundle.js";
import { bundleDeclarations } from "./declarations.js";
import { hashFile, inputsDigest } from "./inputs.js";
import type { RenderInput, RenderedComponent } from "./render.js";

const text = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

/** Every requested component renders as one div; no browser runs. */
async function browser(input: RenderInput): Promise<Map<string, RenderedComponent>> {
  return new Map(
    input.requests.map((request) => [
      request.key,
      { variants: [{ label: null, html: `<div>${request.key}</div>` }] }
    ])
  );
}

const real = ownToolchain();

describe.skipIf(real === null)("what a rendered component was built from", () => {
  async function imported() {
    const root = makeTempDirSync("mokun-inputs-lib-");
    writeReactLibrary(root);
    const out = (await codeComponentFiles({ root, toolchain: real, render: browser }))!;
    return { root, out, byId: new Map(out.index.map((entry) => [entry.id, entry])) };
  }

  it("records the module, the modules and stylesheets it imports and their hashes — not packages", async () => {
    const { root, byId } = await imported();
    const button = byId.get("button")!;
    expect(button.inputs?.[0]?.file).toBe("src/components/Button.tsx");
    expect(button.inputs?.map((input) => input.file).sort()).toEqual([
      "src/components/Button.tsx",
      "src/components/button.css",
      "src/internal/Spinner.tsx",
      "src/lib/cn.ts"
    ]);
    for (const input of button.inputs ?? []) {
      expect(input.hash).toBe(hashFile(path.join(root, ...input.file.split("/")))!);
    }
    // A module with no local import stands alone.
    expect(byId.get("badge")!.inputs?.map((input) => input.file)).toEqual([
      "src/components/Badge.tsx"
    ]);
  });

  it("changes a component's digest when an imported file changes, and only that component's", async () => {
    const { root, byId } = await imported();
    const digest = (id: string): string => {
      const entry = byId.get(id)!;
      return inputsDigest(root, entry.source!, entry.inputs);
    };
    const before = { button: digest("button"), badge: digest("badge") };
    writeFileSync(
      path.join(root, "src", "lib", "cn.ts"),
      "export const cn = (...parts: unknown[]) => parts.filter(Boolean).join('-');\n"
    );
    expect(digest("button")).not.toBe(before.button);
    expect(digest("badge")).toBe(before.badge);
  });

  it("a described component is built from its own module alone", async () => {
    const root = makeTempDirSync("mokun-inputs-described-");
    writeReactLibrary(root);
    const out = (await codeComponentFiles({ root, toolchain: null }))!;
    const button = out.index.find((entry) => entry.id === "button")!;
    expect(button.inputs?.map((input) => input.file)).toEqual(["src/components/Button.tsx"]);
  });
});

describe.skipIf(real === null)("bundle.d.ts and the component READMEs", () => {
  it("types the bundle from the declared props and compiles", async () => {
    const root = makeTempDirSync("mokun-docs-lib-");
    writeReactLibrary(root);
    const out = (await codeComponentFiles({ root, toolchain: real, render: browser }))!;
    const declarations = text(out.files.get("components/bundle.d.ts"));
    expect(declarations).toContain(`variant?: "solid" | "outline" | "ghost";`);
    expect(declarations).toContain('tone: "info" | "warn";');
    // A type from another module is unknown, with its own spelling kept.
    expect(declarations).toMatch(/declared as React\.ReactNode \*\/\n\s+children\?: unknown;/);
    expect(declarations).toContain("declare const PebbleUi: PebbleUiApi;");
    // The component that did not bundle is not declared.
    expect(declarations).not.toContain("Broken");
    expect(declarations).toContain("Crashy: (props: CrashyProps) => unknown;");

    const dir = makeTempDirSync("mokun-docs-types-");
    const file = path.join(dir, "bundle.d.ts");
    writeFileSync(file, declarations);
    writeFileSync(
      path.join(dir, "use.ts"),
      `window.PebbleUi.mount(document.body, "Badge", { tone: "warn" });
PebbleUi.Button({ variant: "ghost" });
`
    );
    const program = ts.createProgram([file, path.join(dir, "use.ts")], {
      noEmit: true,
      strict: true,
      lib: ["lib.es2020.d.ts", "lib.dom.d.ts"],
      types: [],
      skipLibCheck: false
    });
    const problems = ts
      .getPreEmitDiagnostics(program)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    expect(problems).toEqual([]);
  });

  it("writes a README per component: props, variants, sample, use, inputs", async () => {
    const root = makeTempDirSync("mokun-docs-readme-");
    writeReactLibrary(root);
    const out = (await codeComponentFiles({ root, toolchain: real, render: browser }))!;
    const button = out.index.find((entry) => entry.id === "button")!;
    expect(button.readme).toBe("components/button.md");
    const readme = text(out.files.get("components/button.md"));
    expect(readme).toContain("# Button");
    expect(readme).toContain("Source: `src/components/Button.tsx`, export `Button`.");
    expect(readme).toContain(
      '- `variant`: `"solid" | "outline" | "ghost"`, optional, default `"solid"`'
    );
    expect(readme).toContain("`variant` takes `solid`, `outline`, `ghost`");
    expect(readme).toContain('"children": "Button"');
    expect(readme).toContain('window.PebbleUi.mount(element, "Button"');
    expect(readme).toContain("- `src/lib/cn.ts`");
    // Every component has one, and the catalog the readers parse names it.
    for (const entry of out.index) expect(out.files.has(entry.readme!)).toBe(true);
  });

  it("states that a described component has no bundle entry to mount", async () => {
    const root = makeTempDirSync("mokun-docs-described-");
    writeReactLibrary(root);
    const out = (await codeComponentFiles({ root, toolchain: null }))!;
    expect(out.files.has("components/bundle.d.ts")).toBe(false);
    const readme = text(out.files.get("components/card.md"));
    expect(readme).toContain("described from the source");
    expect(readme).not.toContain("## Use");
  });
});

describe("bundleDeclarations", () => {
  it("keeps a type that needs nothing and replaces one that does", () => {
    const source = bundleDeclarations("Ns", [
      {
        key: "Tag",
        props: [
          { name: "label", type: "string", required: true },
          { name: "tags", type: "string[]", required: false },
          { name: "meta", type: "Record<string, number>", required: false },
          { name: "icon", type: "IconName", required: false },
          { name: "onPick", type: "() => void", required: false },
          { name: "cut", type: "{ a: string; b: Some…", required: false },
          { name: "data-x", required: false, default: "'*/'" }
        ]
      }
    ]);
    expect(source).toContain("label: string;");
    expect(source).toContain("tags?: string[];");
    expect(source).toContain("meta?: Record<string, number>;");
    expect(source).toContain("icon?: unknown;");
    expect(source).toContain("onPick?: () => void;");
    expect(source).toContain("cut?: unknown;");
    expect(source).toContain('"data-x"?: unknown;');
    // A comment never ends early.
    expect(source).not.toContain("'*/'");
  });
});

describe("a stale component in the system listing", () => {
  it("is marked on its line, with one line saying what that means", async () => {
    const root = makeTempDirSync("mokun-stale-lib-");
    writeReactLibrary(root);
    const out = (await codeComponentFiles({ root, toolchain: null }))!;
    const system = makeTempDirSync("mokun-stale-system-");
    for (const [rel, bytes] of out.files) {
      const target = path.join(system, ...rel.split("/"));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    }
    expect(existsSync(path.join(system, "components", "button.md"))).toBe(true);
    const fresh = readDesignSystemComponents(system)!;
    expect(fresh.items.some((item) => item.stale)).toBe(false);
    expect(fresh.files).toContain("components/button.md");
    expect(componentListingLines(fresh, "components.json").join("\n")).not.toContain("stale");

    const stale = readDesignSystemComponents(system, new Set(["button"]))!;
    expect(stale.items.filter((item) => item.stale).map((item) => item.id)).toEqual(["button"]);
    const lines = componentListingLines(stale, "components.json");
    expect(lines.filter((line) => line.includes("button ("))[0]).toMatch(/stale\)/);
    expect(lines.at(-1)).toMatch(/^\(stale: the source changed/);
  });
});
