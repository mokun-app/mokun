import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * What the esbuild plugins of the single-file frameworks (`svelte-bundle.ts`,
 * `vue-bundle.ts`) have in common: Mokun's own copy of the framework package,
 * the redirect of every import of that package to it, reads confined to the
 * allowed folders, and the virtual stylesheet modules through which a
 * component's CSS reaches the bundle's stylesheet. The codebase's own copy of
 * the package is never resolved and none of its config is read.
 */

export interface PluginBuild {
  onResolve(
    options: { filter: RegExp; namespace?: string },
    callback: (args: ResolveArgs) => unknown
  ): void;
  onLoad(
    options: { filter: RegExp; namespace?: string },
    callback: (args: { path: string }) => unknown
  ): void;
  resolve(specifier: string, options: Record<string, unknown>): Promise<unknown>;
}

interface ResolveArgs {
  path: string;
  kind: string;
  importer: string;
  pluginData?: unknown;
}

export interface EsbuildPlugin {
  name: string;
  setup(build: PluginBuild): void;
}

/** Mokun's compiler for one framework with where its package lives. */
export interface OwnPackage<Compiler> {
  compiler: Compiler;
  /** The folder of Mokun's package. */
  dir: string;
  /** The `node_modules` folder holding it and its dependencies. */
  nodeModules: string;
}

/** `compiler` with the folder of the package `name` it comes from; null when it is not there. */
export function ownPackage<Compiler>(
  compiler: Compiler | null,
  name: string
): OwnPackage<Compiler> | null {
  if (!compiler) return null;
  try {
    const dir = path.dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));
    return { compiler, dir, nodeModules: path.dirname(dir) };
  } catch (error) {
    noteSuppressedError("design-code-components.package-dir", error, "probe");
    return null;
  }
}

/** The folders as written and with symlinks resolved: esbuild reports a file by its real path. */
export function withRealPaths(dirs: readonly string[]): string[] {
  return dirs.flatMap((dir) => {
    const lexical = path.resolve(dir);
    try {
      return [lexical, realpathSync(lexical)];
    } catch (error) {
      noteSuppressedError("design-code-components.realpath", error, "probe");
      return [lexical];
    }
  });
}

export const inside = (file: string, allowed: readonly string[]): boolean => {
  const abs = path.resolve(file);
  return allowed.some((dir) => abs.startsWith(dir + path.sep));
};

export interface PluginKit {
  /** The allowed folders, as written and real. */
  folders: readonly string[];
  /** A component's path below the codebase's real root, `/`-separated. */
  virtual(file: string): string;
  /** The text of a file inside the allowed folders; throws before reading one outside. */
  read(file: string): Promise<string>;
  /** Keeps `css` for the component `file` and returns the import line that adds it to the stylesheet ("" for no CSS). */
  style(file: string, css: string): string;
}

interface KitOptions {
  /** Import specifiers sent to Mokun's copy of the package. */
  imports: RegExp;
  /** The folder of Mokun's package; imports are resolved from it. */
  dir: string;
  /** Namespace of the virtual stylesheet modules, unique per plugin. */
  namespace: string;
  root: string;
  allowed: readonly string[];
}

/** Registers the redirect and the virtual stylesheets on `build`. */
export function installKit(build: PluginBuild, options: KitOptions): PluginKit {
  const { namespace } = options;
  const styles = new Map<string, string>();
  const folders = withRealPaths(options.allowed);
  const realRoot = withRealPaths([options.root]).at(-1)!;
  const virtual = (file: string): string => path.relative(realRoot, file).split(path.sep).join("/");
  build.onResolve({ filter: options.imports }, async (args) => {
    if (args.pluginData === namespace) return undefined;
    return build.resolve(args.path, {
      kind: args.kind,
      importer: args.importer,
      resolveDir: options.dir,
      pluginData: namespace
    });
  });
  build.onResolve({ filter: new RegExp(`^${namespace}:`) }, (args) => ({
    path: args.path.slice(namespace.length + 1),
    namespace
  }));
  build.onLoad({ filter: /.*/, namespace }, (args) => ({
    contents: styles.get(args.path) ?? "",
    loader: "css"
  }));
  return {
    folders,
    virtual,
    async read(file) {
      if (!inside(file, folders)) throw new Error(`${file} lies outside the source`);
      return readFile(file, "utf8");
    },
    style(file, css) {
      if (!css) return "";
      styles.set(virtual(file), css);
      return `\nimport ${JSON.stringify(`${namespace}:${virtual(file)}`)};`;
    }
  };
}
