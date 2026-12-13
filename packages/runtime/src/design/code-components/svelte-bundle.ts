import path from "node:path";

import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { installKit, ownPackage, type EsbuildPlugin, type OwnPackage } from "./bundle-plugin.js";
import {
  loadSvelteCompiler,
  parseLenient,
  preprocessorNeed,
  type SvelteCompiler
} from "./svelte.js";

/**
 * What the bundler needs to build Svelte components: an esbuild plugin of
 * Mokun's own that compiles `.svelte` files and `.svelte.js` / `.svelte.ts`
 * modules with Mokun's Svelte compiler, and sends every `svelte` /
 * `svelte/*` import — the compiled output's runtime, the codebase's own — to
 * Mokun's copy, so compiler and runtime are one version and no package of the
 * codebase is used as a tool. The codebase's `svelte.config.js` and its
 * preprocessors are never read or run: a component that needs one (a
 * `lang="scss"` style, a `lang="coffee"` script) does not compile. A file
 * outside the allowed folders is refused before it is read; the scoped CSS of
 * each component is handed to the bundle's stylesheet as a virtual module named
 * by the component's path below the codebase (`bundle-plugin.ts`).
 */

export type SvelteSupport = OwnPackage<SvelteCompiler>;

/** Mokun's Svelte, or null when the package is not there. */
export const ownSvelte = (): SvelteSupport | null => ownPackage(loadSvelteCompiler(), "svelte");

const PLAIN_SCRIPT = /\.svelte\.(?:js|ts)$/;

type Transform = (code: string, options: { loader: "ts" }) => Promise<{ code: string }>;

/** The esbuild plugin for a build that holds Svelte entries; `allowed` are the folders a file may be read from. */
export function sveltePlugin(
  svelte: SvelteSupport,
  root: string,
  allowed: readonly string[],
  transform: Transform | undefined
): EsbuildPlugin {
  return {
    name: "mokun-svelte",
    setup(build) {
      const kit = installKit(build, {
        imports: /^svelte(?:\/|$)/,
        dir: svelte.dir,
        namespace: "mokun-svelte-css",
        root,
        allowed
      });
      build.onLoad({ filter: /\.svelte$/ }, async (args) => {
        try {
          const source = await kit.read(args.path);
          const ast = parseLenient(svelte.compiler, source, args.path);
          const lang = preprocessorNeed(ast);
          if (lang) throw new Error(`needs a preprocessor (lang="${lang}")`);
          const out = svelte.compiler.compile(source, {
            generate: "client",
            css: "external",
            filename: args.path,
            dev: false
          });
          return {
            contents: out.js.code + kit.style(args.path, out.css?.code ?? ""),
            loader: "js",
            resolveDir: path.dirname(args.path)
          };
        } catch (error) {
          return { errors: [{ text: unknownErrorMessage(error) }] };
        }
      });
      build.onLoad({ filter: PLAIN_SCRIPT }, async (args) => {
        try {
          let source = await kit.read(args.path);
          if (args.path.endsWith(".ts")) {
            if (!transform) throw new Error("no TypeScript transform is available");
            source = (await transform(source, { loader: "ts" })).code;
          }
          const out = svelte.compiler.compileModule(source, {
            generate: "client",
            filename: args.path,
            dev: false
          });
          return { contents: out.js.code, loader: "js", resolveDir: path.dirname(args.path) };
        } catch (error) {
          return { errors: [{ text: unknownErrorMessage(error) }] };
        }
      });
    }
  };
}
