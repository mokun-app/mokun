import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  inside,
  installKit,
  ownPackage,
  type EsbuildPlugin,
  type OwnPackage,
  type PluginKit
} from "./bundle-plugin.js";
import { loadVueCompiler, unsupportedBlock, type VueCompiler } from "./vue.js";

/**
 * What the bundler needs to build Vue components: an esbuild plugin of
 * Mokun's own that compiles `.vue` files with Mokun's Vue compiler
 * (`parse`, `compileScript`, `compileTemplate`, `compileStyle`) and sends every
 * `vue` / `@vue/*` import — the compiled output's runtime, the codebase's own —
 * to Mokun's copy, so compiler and runtime are one version and no package of
 * the codebase is used as a tool. The codebase's `vite.config`, `vue.config`
 * and postcss config are never read or run: a component that needs a
 * preprocessor (`lang="scss"`, `lang="pug"`), an external block (`src`) or CSS
 * modules does not compile. A file outside the allowed folders is refused
 * before it is read, and so is a file the compiler looks up to resolve an
 * imported prop type. A type behind an alias or from a package goes through
 * TypeScript's resolver, loaded on the first such import and reading through
 * that same confined access; a tsconfig is data to it, and a type it cannot
 * find fails that component with the compiler's reason. The CSS of each component is handed to the bundle's stylesheet as a
 * virtual module (`bundle-plugin.ts`).
 */

export type VueSupport = OwnPackage<VueCompiler>;

/** Mokun's Vue, or null when the package is not there. */
export function ownVue(): VueSupport | null {
  const vue = ownPackage(loadVueCompiler(), "vue");
  vue?.compiler.registerTS(() => createRequire(import.meta.url)("typescript"));
  return vue;
}

/** The feature flags Vue's bundler build reads; a Vue build sets them, no other build does. */
export const VUE_DEFINES = {
  __VUE_OPTIONS_API__: "true",
  __VUE_PROD_DEVTOOLS__: "false",
  __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false"
} as const;

type Transform = (code: string, options: { loader: "ts" }) => Promise<{ code: string }>;

/** The file access the compiler gets for imported prop types: only inside the allowed folders, by real path. */
function confinedFs(folders: readonly string[]): {
  fileExists(file: string): boolean;
  readFile(file: string): string | undefined;
} {
  const allowed = (file: string): boolean => {
    try {
      return inside(realpathSync(file), folders);
    } catch (error) {
      noteSuppressedError("design-code-components.vue-fs", error, "probe");
      return false;
    }
  };
  return {
    fileExists: (file) => allowed(file) && statSync(file).isFile(),
    readFile: (file) => (allowed(file) ? readFileSync(file, "utf8") : undefined)
  };
}

const failure = (error: unknown): string =>
  typeof error === "string" ? error : unknownErrorMessage(error);

/** The first error a compile step reports, as a failure. */
function raise(errors: ReadonlyArray<string | { message: string }>): void {
  if (errors[0] !== undefined) throw new Error(failure(errors[0]));
}

/** The module text of one `.vue` file: its script with the render function, scope id and style import. */
async function compileSfc(
  sfc: VueCompiler,
  kit: PluginKit,
  transform: Transform | undefined,
  file: string
): Promise<string> {
  const source = await kit.read(file);
  const parsed = sfc.parse(source, { filename: file });
  raise(parsed.errors);
  const { descriptor } = parsed;
  const need = unsupportedBlock(descriptor);
  if (need) throw new Error(need);
  const id = createHash("sha256").update(kit.virtual(file)).digest("hex").slice(0, 8);
  const scopeId = `data-v-${id}`;
  const scoped = descriptor.styles.some((style) => style.scoped === true);
  const hasScript = descriptor.script !== null || descriptor.scriptSetup !== null;
  const inline = descriptor.scriptSetup !== null && descriptor.template !== null;
  let script = "export default {};";
  let bindings: Record<string, string> | undefined;
  if (hasScript) {
    const out = sfc.compileScript(descriptor, {
      id,
      isProd: true,
      inlineTemplate: inline,
      fs: confinedFs(kit.folders)
    });
    bindings = out.bindings;
    script = out.content;
    if ((descriptor.scriptSetup ?? descriptor.script)?.lang === "ts") {
      if (!transform) throw new Error("no TypeScript transform is available");
      script = (await transform(script, { loader: "ts" })).code;
    }
  }
  const parts = [sfc.rewriteDefault(script, "_sfc_main")];
  if (!inline && descriptor.template) {
    const template = sfc.compileTemplate({
      source: descriptor.template.content,
      filename: file,
      id,
      scoped,
      isProd: true,
      compilerOptions: { bindingMetadata: bindings }
    });
    raise(template.errors);
    parts.push(template.code, "_sfc_main.render = render;");
  }
  if (scoped) parts.push(`_sfc_main.__scopeId = ${JSON.stringify(scopeId)};`);
  parts.push("export default _sfc_main;");
  const css = descriptor.styles.map((style) => {
    const out = sfc.compileStyle({
      source: style.content,
      filename: file,
      id: scopeId,
      scoped: style.scoped === true
    });
    raise(out.errors);
    return out.code;
  });
  return parts.join("\n") + kit.style(file, css.join("\n"));
}

/** The esbuild plugin for a build that holds Vue entries; `allowed` are the folders a file may be read from. */
export function vuePlugin(
  vue: VueSupport,
  root: string,
  allowed: readonly string[],
  transform: Transform | undefined
): EsbuildPlugin {
  return {
    name: "mokun-vue",
    setup(build) {
      const kit = installKit(build, {
        imports: /^(?:vue|@vue\/[\w.-]+)(?:\/|$)/,
        dir: vue.dir,
        namespace: "mokun-vue-css",
        root,
        allowed
      });
      build.onLoad({ filter: /\.vue$/ }, async (args) => {
        try {
          return {
            contents: await compileSfc(vue.compiler, kit, transform, args.path),
            loader: "js",
            resolveDir: path.dirname(args.path)
          };
        } catch (error) {
          return { errors: [{ text: unknownErrorMessage(error) }] };
        }
      });
    }
  };
}
