import { createRequire } from "node:module";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { asNode, type AstNode } from "./ast-node.js";
import { componentName, pascalName } from "./framework.js";
import type { ParsedModule } from "./parse.js";
import { readVueProps, declaredName, type VueScript } from "./vue-props.js";
import { vueMarkup } from "./vue-markup.js";

/**
 * Vue 3 single-file components, read with Vue's own compiler (Mokun's copy —
 * the codebase's `vue` package is never loaded). A `.vue` file is one
 * component, named by `defineOptions({ name })` / the `name` option, else by
 * the capitalized file name or by the capitalized name a barrel re-exports its
 * default under. `vue/compiler-sfc` is loaded the first time a Vue file is
 * met; without the package no Vue file is read and a React or Svelte codebase
 * is unaffected.
 */

export interface VueBlock {
  type: string;
  content: string;
  lang?: string;
  src?: string;
  scoped?: boolean;
  module?: boolean | string;
  setup?: boolean;
}

export interface VueDescriptor {
  template: (VueBlock & { ast?: unknown }) | null;
  script: VueBlock | null;
  scriptSetup: VueBlock | null;
  styles: VueBlock[];
}

export interface VueCompiler {
  /** How the compiler finds TypeScript when an imported type needs its resolver. */
  registerTS(load: () => unknown): void;
  parse(
    source: string,
    options: { filename: string }
  ): { descriptor: VueDescriptor; errors: Array<{ message: string }> };
  compileScript(
    descriptor: VueDescriptor,
    options: {
      id: string;
      isProd: boolean;
      inlineTemplate: boolean;
      fs: { fileExists(file: string): boolean; readFile(file: string): string | undefined };
    }
  ): { content: string; bindings?: Record<string, string> };
  compileTemplate(options: {
    source: string;
    filename: string;
    id: string;
    scoped: boolean;
    isProd: boolean;
    compilerOptions: { bindingMetadata?: Record<string, string> | undefined };
  }): { code: string; errors: Array<string | { message: string }> };
  compileStyle(options: { source: string; filename: string; id: string; scoped: boolean }): {
    code: string;
    errors: Array<{ message: string }>;
  };
  rewriteDefault(source: string, as: string): string;
  babelParse(
    source: string,
    options: { sourceType: "module"; plugins: string[] }
  ): { program: { body: unknown[] } };
}

let compiler: VueCompiler | null | undefined;

/** Mokun's `vue/compiler-sfc`, or null when the package is not there. */
export function loadVueCompiler(): VueCompiler | null {
  if (compiler !== undefined) return compiler;
  try {
    compiler = createRequire(import.meta.url)("vue/compiler-sfc") as VueCompiler;
  } catch (error) {
    noteSuppressedError("design-code-components.vue", error, "probe");
    compiler = null;
  }
  return compiler;
}

/** Block languages that need no preprocessor: a script is TypeScript or JavaScript, a template HTML, a style CSS. */
const PLAIN_LANGS = {
  script: ["ts", "js"],
  template: ["html"],
  style: ["css"]
} as const;

const isPlain = (block: VueBlock): boolean =>
  block.lang === undefined ||
  (PLAIN_LANGS[block.type as keyof typeof PLAIN_LANGS] as readonly string[] | undefined)?.includes(
    block.lang
  ) === true;

/** Why a descriptor cannot be compiled without the codebase's own tooling; null when it can. */
export function unsupportedBlock(descriptor: VueDescriptor): string | null {
  const blocks = [
    descriptor.template,
    descriptor.script,
    descriptor.scriptSetup,
    ...descriptor.styles
  ];
  for (const block of blocks) {
    if (block && !isPlain(block)) return `needs a preprocessor (lang="${block.lang}")`;
    if (block?.src) return `reads an external block (src="${block.src}")`;
    if (block?.module) return "uses CSS modules (<style module>)";
  }
  return null;
}

/** A script block as Babel's syntax tree; null for a block the importer cannot read. */
function scriptOf(sfc: VueCompiler, block: VueBlock | null): VueScript | null {
  if (!block || !isPlain(block) || block.src) return null;
  try {
    const plugins = block.lang === "ts" ? ["typescript"] : [];
    const body = sfc.babelParse(block.content, { sourceType: "module", plugins }).program.body;
    return { body: body.flatMap((node) => asNode(node) ?? []), source: block.content };
  } catch (error) {
    noteSuppressedError("design-code-components.vue-script", error, "probe");
    return null;
  }
}

const importsOf = (script: VueScript | null): string[] =>
  (script?.body ?? []).flatMap((stmt: AstNode) => {
    const from = asNode(stmt.source);
    return stmt.type === "ImportDeclaration" && typeof from?.value === "string" ? [from.value] : [];
  });

/** What one `.vue` file declares, in the shape a parsed React module has; null when it does not parse. */
export function parseVueModule(file: string, source: string): ParsedModule | null {
  const sfc = loadVueCompiler();
  if (!sfc) return null;
  try {
    const { descriptor, errors } = sfc.parse(source, { filename: file });
    if (errors.length > 0) return null;
    const setup = scriptOf(sfc, descriptor.scriptSetup);
    const plain = scriptOf(sfc, descriptor.script);
    const given = declaredName(setup, plain);
    const name = (given && pascalName(given)) || componentName(file);
    if (!name) return null;
    const template =
      descriptor.template && isPlain(descriptor.template) ? descriptor.template : null;
    return {
      components: [
        {
          name,
          exportedAs: ["default"],
          props: readVueProps(setup, plain),
          markup: isRecord(template?.ast) ? vueMarkup(template.ast) : []
        }
      ],
      reexports: [],
      imports: [...importsOf(setup), ...importsOf(plain)]
    };
  } catch (error) {
    noteSuppressedError("design-code-components.vue-parse", error, "probe");
    return null;
  }
}
