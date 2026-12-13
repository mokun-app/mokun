import path from "node:path";

import { asRecord } from "../../utils/unknown-record.js";
import type { EsbuildPlugin } from "./bundle-plugin.js";

/**
 * The path aliases a codebase's imports use, read as data from every
 * `tsconfig*.json` / `jsconfig.json` (a Vite project keeps `paths` in
 * `tsconfig.app.json`, a monorepo one config per package) and, beside a
 * `svelte.config.*`, SvelteKit's fixed `$lib` (its tsconfig is generated and
 * not in the repository; the config file is noted, never read). An alias counts
 * below the folder of its config, the nearest config first; a target outside
 * the codebase is left out. The finder and the bundler read the same list.
 */

export interface PathAlias {
  /** Folder of the config, relative to the codebase root ("" for the root). */
  dir: string;
  /** What an import starts with; without `wildcard` the whole specifier. */
  pattern: string;
  /** What replaces it, relative to the codebase root. */
  target: string;
  wildcard: boolean;
}

const CONFIG_FILE = /(?:^|\/)(?:tsconfig(?:\.[\w-]+)?|jsconfig)\.json$/;
const KIT_FILE = /(?:^|\/)svelte\.config\.[cm]?[jt]s$/;

const folderOf = (file: string): string => {
  const dir = path.posix.dirname(file);
  return dir === "." ? "" : dir;
};

function aliasesOf(config: Record<string, unknown>, dir: string): PathAlias[] {
  const options = asRecord(config.compilerOptions);
  const base = typeof options?.baseUrl === "string" ? options.baseUrl : ".";
  return Object.entries(asRecord(options?.paths) ?? {}).flatMap(([pattern, targets]) => {
    const first: unknown = Array.isArray(targets) ? targets[0] : undefined;
    if (typeof first !== "string") return [];
    const wildcard = pattern.endsWith("*") && first.endsWith("*");
    if (pattern.includes("*") && !wildcard) return [];
    const target = path.posix.join(dir, base, wildcard ? first.slice(0, -1) : first);
    if (target.startsWith("../") || path.posix.isAbsolute(target)) return [];
    return [{ dir, pattern: wildcard ? pattern.slice(0, -1) : pattern, target, wildcard }];
  });
}

/** The aliases of the codebase, most specific first; `readJson` reads one config (null when unreadable). */
export async function readPathAliases(
  files: Iterable<string>,
  readJson: (file: string) => Promise<Record<string, unknown> | null>
): Promise<PathAlias[]> {
  const aliases: PathAlias[] = [];
  for (const file of files) {
    if (KIT_FILE.test(file)) {
      const dir = folderOf(file);
      const lib = path.posix.join(dir, "src/lib");
      aliases.push(
        { dir, pattern: "$lib", target: lib, wildcard: false },
        { dir, pattern: "$lib/", target: `${lib}/`, wildcard: true }
      );
    } else if (CONFIG_FILE.test(file)) {
      const json = await readJson(file);
      if (json) aliases.push(...aliasesOf(json, folderOf(file)));
    }
  }
  return aliases.sort((a, b) => b.dir.length - a.dir.length || b.pattern.length - a.pattern.length);
}

const below = (dir: string, file: string): boolean => dir === "" || file.startsWith(`${dir}/`);

/** The path below the codebase root that `specifier`, imported from `importer`, is an alias of. */
export function aliasTarget(
  aliases: readonly PathAlias[],
  importer: string,
  specifier: string
): string | undefined {
  for (const alias of aliases) {
    if (!below(alias.dir, importer)) continue;
    if (!alias.wildcard && specifier === alias.pattern) return alias.target;
    if (alias.wildcard && specifier.startsWith(alias.pattern)) {
      return alias.target + specifier.slice(alias.pattern.length);
    }
  }
  return undefined;
}

const RESOLVED = "mokun-alias";

/** An esbuild plugin of Mokun's own that resolves the aliases; the bundler's confinement checks what it finds. */
export function aliasPlugin(root: string, aliases: readonly PathAlias[]): EsbuildPlugin {
  const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const filter = new RegExp(
    `^(?:${[...new Set(aliases.map((a) => escape(a.pattern)))].join("|")})`
  );
  return {
    name: RESOLVED,
    setup(build) {
      build.onResolve({ filter }, async (args) => {
        if (args.pluginData === RESOLVED) return undefined;
        const importer = path.relative(root, args.importer).split(path.sep).join("/");
        const target = aliasTarget(aliases, importer, args.path);
        if (target === undefined) return undefined;
        return build.resolve(path.join(root, target), {
          kind: args.kind,
          importer: args.importer,
          resolveDir: root,
          pluginData: RESOLVED
        });
      });
    }
  };
}
