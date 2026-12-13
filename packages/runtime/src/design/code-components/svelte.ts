import { createRequire } from "node:module";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { asNode, nodesOf, type AstNode } from "./ast-node.js";
import { componentName } from "./framework.js";
import type { ParsedModule } from "./parse.js";
import { attributeText } from "./svelte-ast.js";
import { svelteMarkup } from "./svelte-markup.js";
import { readSvelteProps } from "./svelte-props.js";

/**
 * Svelte components, read with Svelte's own compiler (Mokun's copy — the
 * codebase's `svelte` package is never loaded). A `.svelte` file is one
 * component, named by the capitalized file name or by the capitalized name a
 * barrel re-exports its default under. `svelte/compiler` is loaded the first
 * time a Svelte file is met; without the package no Svelte file is read and a
 * React codebase is unaffected.
 */

export interface SvelteCompiler {
  parse(source: string, options: { modern: true; filename?: string }): unknown;
  compile(
    source: string,
    options: { generate: "client"; css: "external"; filename: string; dev: false }
  ): { js: { code: string }; css: { code: string } | null };
  compileModule(
    source: string,
    options: { generate: "client"; filename: string; dev: false }
  ): { js: { code: string } };
}

let compiler: SvelteCompiler | null | undefined;

/** Mokun's `svelte/compiler`, or null when the package is not there. */
export function loadSvelteCompiler(): SvelteCompiler | null {
  if (compiler !== undefined) return compiler;
  try {
    compiler = createRequire(import.meta.url)("svelte/compiler") as SvelteCompiler;
  } catch (error) {
    noteSuppressedError("design-code-components.svelte", error, "probe");
    compiler = null;
  }
  return compiler;
}

/** The `lang` of a `<script>` / `<style>` block that only a preprocessor could turn into JavaScript / CSS; null when it needs none. */
export function preprocessorNeed(ast: unknown): string | null {
  const root = isRecord(ast) ? ast : {};
  for (const [block, plain] of [
    ["instance", ["ts", "typescript", "js", "javascript"]],
    ["module", ["ts", "typescript", "js", "javascript"]],
    ["css", ["css"]]
  ] as const) {
    const node = asNode(root[block]);
    for (const attr of nodesOf(node?.attributes)) {
      const lang = attr.name === "lang" ? attributeText(attr.value) : null;
      if (lang && !(plain as readonly string[]).includes(lang.toLowerCase())) return lang;
    }
  }
  return null;
}

const bodyOf = (script: unknown): AstNode[] => nodesOf(asNode(asNode(script)?.content)?.body);

const importsOf = (script: unknown): string[] =>
  bodyOf(script).flatMap((stmt) => {
    const from = asNode(stmt.source);
    return stmt.type === "ImportDeclaration" && typeof from?.value === "string" ? [from.value] : [];
  });

const STYLE_BLOCK = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/g;

/**
 * The parsed file. A style block in a language CSS cannot parse (SCSS
 * variables) makes the parser fail; the file is then read again with the
 * contents of its style blocks blanked, so the script and the template can
 * still be read and `preprocessorNeed` can name the block's `lang`.
 */
export function parseLenient(svelte: SvelteCompiler, source: string, filename: string): unknown {
  try {
    return svelte.parse(source, { modern: true, filename });
  } catch (error) {
    noteSuppressedError("design-code-components.svelte-style", error, "probe");
    const blanked = source.replace(
      STYLE_BLOCK,
      (_all, open: string, body: string, close: string) =>
        `${open}${body.replace(/[^\n]/g, " ")}${close}`
    );
    if (blanked === source) throw error;
    return svelte.parse(blanked, { modern: true, filename });
  }
}

/** What one `.svelte` file declares, in the shape a parsed React module has; null when it does not parse. */
export function parseSvelteModule(file: string, source: string): ParsedModule | null {
  const svelte = loadSvelteCompiler();
  const name = componentName(file);
  if (!svelte || !name) return null;
  try {
    const ast = parseLenient(svelte, source, file);
    const root = isRecord(ast) ? ast : {};
    return {
      components: [
        {
          name,
          exportedAs: ["default"],
          props: readSvelteProps(bodyOf(root.instance), source),
          markup: svelteMarkup(root.fragment)
        }
      ],
      reexports: [],
      imports: [...importsOf(root.instance), ...importsOf(root.module)]
    };
  } catch (error) {
    noteSuppressedError("design-code-components.svelte-parse", error, "probe");
    return null;
  }
}
