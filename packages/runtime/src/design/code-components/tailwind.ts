import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";
import { MAX_COMPONENT_INPUTS } from "../design-system-components.js";
import { aliasTarget, type PathAlias } from "./aliases.js";
import { inside, withRealPaths } from "./bundle-plugin.js";
import { MAX_SHEET_BYTES, type SheetFile } from "./tokens.js";
import { truncate } from "../../utils/text-utils.js";

/**
 * The CSS behind the Tailwind classes of a bundle. A codebase that styles with
 * Tailwind builds that CSS in its own pipeline, which Mokun never runs; here
 * Mokun's copy of Tailwind compiles the codebase's entry stylesheet (the one
 * that imports `tailwindcss`, or holds the v3 `@tailwind` directives) against
 * the class names found in the finished bundle script. Nothing of the codebase
 * runs: `@plugin` and `@config` are given an empty plugin and config (their
 * files are JavaScript), so a theme that lives there stays missing and the
 * result says so. Stylesheets are read only inside the codebase, by real path.
 */

/**
 * Class-name candidates handed to the compiler. A bundle yields about 25 distinct tokens per kB of script
 * (6,000 for 245 kB), so the 8 MiB bundle cap gives ~200,000; 400,000 tokens compile in ~0.5 s.
 * @provenance cap
 */
const MAX_CANDIDATES = 400_000;
/**
 * Longest token that can be a class: the longest arbitrary-value utility measured in common component libraries is under 120 characters.
 * @provenance cap
 */
const MAX_CANDIDATE_LENGTH = 160;

const COMMENT = /\/\*[\s\S]*?\*\//g;
const IMPORT = /@import\s+(?:url\(\s*)?["']tailwindcss(?=["'/])/;
const DIRECTIVE = /@tailwind\s/;
const V3_DIRECTIVE = /@tailwind\s+[\w-]+\s*;?/g;
const THEME = /@theme\b/;
const TOKEN_BREAK = /[\s"'`\\]+/;
const OWN_ID = /^tailwindcss(?:\/|$)/;

interface TailwindCompiler {
  build(candidates: string[]): string;
}

interface Loaded {
  path: string;
  base: string;
  content: string;
}

export interface TailwindSupport {
  compile(
    css: string,
    options: {
      base: string;
      loadStylesheet(id: string, base: string): Promise<Loaded>;
      loadModule(id: string, base: string, kind: "plugin" | "config"): Promise<unknown>;
    }
  ): Promise<TailwindCompiler>;
  /** The folder of Mokun's package. */
  dir: string;
}

let support: TailwindSupport | null | undefined;

/** Mokun's Tailwind compiler, loaded the first time a codebase has a Tailwind stylesheet; null when the package is not there. */
export function loadTailwind(): TailwindSupport | null {
  if (support !== undefined) return support;
  try {
    const require = createRequire(import.meta.url);
    const api = require("tailwindcss") as { compile?: unknown };
    if (typeof api.compile !== "function") throw new Error("tailwindcss has no compile");
    const dir = path.dirname(require.resolve("tailwindcss/package.json"));
    support = { compile: api.compile as TailwindSupport["compile"], dir };
  } catch (error) {
    noteSuppressedError("design-code-components.tailwind", error, "probe");
    support = null;
  }
  return support;
}

const withoutComments = (text: string): string => text.replace(COMMENT, "");

/** Whether a stylesheet is a Tailwind entry: it imports `tailwindcss` or holds `@tailwind` directives. */
export function isTailwindSheet(text: string): boolean {
  const css = withoutComments(text);
  return IMPORT.test(css) || DIRECTIVE.test(css);
}

const dirSegments = (file: string): string[] => file.split("/").slice(0, -1);

/**
 * The entry among the codebase's stylesheets: the Tailwind one nearest the
 * components (the tree distance to their deepest shared folder), then one
 * declaring `@theme`, then the shortest path.
 */
export function entrySheet(
  sheets: readonly SheetFile[],
  components: readonly string[]
): SheetFile | null {
  const candidates = sheets.filter((sheet) => isTailwindSheet(sheet.text));
  if (candidates.length === 0) return null;
  const dirs = components.map(dirSegments);
  let shared = dirs[0] ?? [];
  for (const dir of dirs) {
    let at = 0;
    while (at < shared.length && at < dir.length && shared[at] === dir[at]) at += 1;
    shared = shared.slice(0, at);
  }
  const distance = (sheet: SheetFile): number => {
    const own = dirSegments(sheet.file);
    let at = 0;
    while (at < shared.length && at < own.length && shared[at] === own[at]) at += 1;
    return shared.length - at + (own.length - at);
  };
  const declaresTheme = (sheet: SheetFile): number =>
    THEME.test(withoutComments(sheet.text)) ? 0 : 1;
  return (
    [...candidates].sort(
      (a, b) =>
        distance(a) - distance(b) ||
        declaresTheme(a) - declaresTheme(b) ||
        a.file.length - b.file.length ||
        a.file.localeCompare(b.file)
    )[0] ?? null
  );
}

/** The distinct whitespace-, quote- and backtick-separated tokens of the script: every class name it holds is among them, the compiler drops the rest. */
export function candidatesOf(js: string): string[] {
  const tokens = new Set<string>();
  for (const token of js.split(TOKEN_BREAK)) {
    if (token && token.length <= MAX_CANDIDATE_LENGTH) tokens.add(token);
    if (tokens.size >= MAX_CANDIDATES) break;
  }
  return [...tokens];
}

const toPosix = (file: string): string => file.split(path.sep).join("/");

/** Where `id`, imported from `base`, may be: the aliases, the importer's folder, the codebase's `node_modules` up to its root. */
function places(id: string, base: string, root: string, aliases: readonly PathAlias[]): string[] {
  const inRoot = toPosix(path.relative(root, base));
  const importer = inRoot && !inRoot.startsWith("..") ? `${inRoot}/_` : "_";
  const aliased = aliasTarget(aliases, importer, id);
  if (aliased !== undefined) return [path.join(root, aliased)];
  if (id.startsWith(".") || path.isAbsolute(id)) return [path.resolve(base, id)];
  const found: string[] = [];
  for (let dir = path.resolve(base); ; dir = path.dirname(dir)) {
    found.push(path.join(dir, "node_modules", id));
    if (dir === root || dir === path.dirname(dir)) break;
  }
  return found;
}

/** The file a place names: itself, with `.css`, a folder's `index.css` or its package's `style` field; null when there is none. */
async function stylesheetAt(place: string): Promise<string | null> {
  const isFile = async (file: string): Promise<boolean> => {
    try {
      return (await stat(file)).isFile();
    } catch (error) {
      noteSuppressedError("design-code-components.tailwind.stat", error, "probe");
      return false;
    }
  };
  for (const file of place.endsWith(".css") ? [place] : [`${place}.css`, place]) {
    if (await isFile(file)) return file;
  }
  if (await isFile(path.join(place, "index.css"))) return path.join(place, "index.css");
  try {
    const manifest = asRecord(JSON.parse(await readFile(path.join(place, "package.json"), "utf8")));
    const style = manifest?.style;
    return typeof style === "string" ? path.join(place, style) : null;
  } catch (error) {
    noteSuppressedError("design-code-components.tailwind.manifest", error, "probe");
    return null;
  }
}

export interface StylesheetLoaderOptions {
  root: string;
  /** Mokun's Tailwind folder: `tailwindcss` and `tailwindcss/*` always resolve inside it. */
  tailwindDir: string;
  aliases: readonly PathAlias[];
  /** Reads a file already confined; tests replace it. */
  read?: (file: string) => Promise<string>;
}

/** What `loadStylesheet` read of the codebase, relative to its root and without `node_modules`. */
export interface StylesheetLoader {
  load: (id: string, base: string) => Promise<Loaded>;
  files: Set<string>;
}

/** A stylesheet that cannot be found or lies outside the codebase compiles as empty: a repository without `node_modules` still deserves its theme. */
export function stylesheetLoader(options: StylesheetLoaderOptions): StylesheetLoader {
  const read = options.read ?? ((file: string) => readFile(file, "utf8"));
  const allowed = withRealPaths([options.root]);
  const realRoot = allowed.at(-1)!;
  const ownDirs = withRealPaths([options.tailwindDir]);
  const ownDir = ownDirs.at(-1)!;
  const files = new Set<string>();
  const realOf = (dir: string): string => {
    try {
      return realpathSync(dir);
    } catch (error) {
      noteSuppressedError("design-code-components.tailwind.realpath", error, "probe");
      return path.resolve(dir);
    }
  };
  const confined = async (file: string, folders: readonly string[]): Promise<Loaded> => {
    const real = realpathSync(file);
    if (!inside(real, folders)) throw new Error(`${file} lies outside the source`);
    if ((await stat(real)).size > MAX_SHEET_BYTES) throw new Error(`${file} is too large`);
    return { path: real, base: path.dirname(real), content: await read(real) };
  };
  const loadOwn = async (id: string, base: string): Promise<Loaded> => {
    const target = OWN_ID.test(id)
      ? path.join(ownDir, id.slice("tailwindcss".length) || "index")
      : path.resolve(base, id);
    const file = await stylesheetAt(target);
    if (!file) throw new Error(`${id} is not a Tailwind stylesheet`);
    return confined(file, ownDirs);
  };
  const load = async (id: string, base: string): Promise<Loaded> => {
    try {
      const here = realOf(base);
      if (OWN_ID.test(id) || inside(path.join(here, "_"), ownDirs)) return await loadOwn(id, here);
      if (files.size >= MAX_COMPONENT_INPUTS) throw new Error("too many stylesheets");
      for (const place of places(id, here, realRoot, options.aliases)) {
        const file = await stylesheetAt(place);
        if (!file) continue;
        const loaded = await confined(file, allowed);
        const rel = toPosix(path.relative(realRoot, loaded.path));
        if (!rel.split("/").includes("node_modules")) files.add(rel);
        return loaded;
      }
      throw new Error(`${id} was not found`);
    } catch (error) {
      noteSuppressedError("design-code-components.tailwind.sheet", error, "best-effort");
      return { path: id, base, content: "" };
    }
  };
  return { load, files };
}

export interface TailwindResult {
  /** The compiled CSS; "" when the compile failed. */
  css: string;
  /** The entry sheet, relative to the codebase. */
  sheet: string;
  /** The codebase files the CSS depends on: the entry sheet and the sheets of the codebase it imported. */
  files: string[];
  /** A `@config`, a `@plugin` or a v3 sheet was set aside: custom values of the theme may be missing. */
  skipped: boolean;
  /** Why the compile failed. */
  error?: string;
}

export interface TailwindInput {
  root: string;
  sheets: readonly SheetFile[];
  /** The component modules of the bundle, relative to the codebase. */
  components: readonly string[];
  /** The finished bundle script. */
  js: string;
  aliases: readonly PathAlias[];
  load?: () => TailwindSupport | null;
}

/** v3 directives become the v4 import, so the default utilities exist. */
const v4Source = (text: string): { css: string; v3: boolean } => {
  const css = withoutComments(text);
  if (IMPORT.test(css)) return { css: text, v3: false };
  return { css: `@import "tailwindcss";\n${text.replace(V3_DIRECTIVE, "")}`, v3: true };
};

/** The Tailwind CSS of a bundle; null when the codebase has no Tailwind sheet or Mokun has no Tailwind (then nothing is loaded and the bundle stays as it is). */
export async function compileTailwind(input: TailwindInput): Promise<TailwindResult | null> {
  const entry = entrySheet(input.sheets, input.components);
  if (!entry) return null;
  const tailwind = (input.load ?? loadTailwind)();
  if (!tailwind) return null;
  const source = v4Source(entry.text);
  const loader = stylesheetLoader({
    root: input.root,
    tailwindDir: tailwind.dir,
    aliases: input.aliases
  });
  let skipped = source.v3;
  const result = (css: string, error?: string): TailwindResult => ({
    css,
    sheet: entry.file,
    files: [entry.file, ...[...loader.files].filter((file) => file !== entry.file)],
    skipped,
    ...(error ? { error } : {})
  });
  try {
    const compiler = await tailwind.compile(source.css, {
      base: path.dirname(path.join(input.root, entry.file)),
      loadStylesheet: loader.load,
      loadModule: (id, base, kind) => {
        skipped = true;
        return Promise.resolve({ path: id, base, module: kind === "plugin" ? () => {} : {} });
      }
    });
    return result(compiler.build(candidatesOf(input.js)));
  } catch (error) {
    noteSuppressedError("design-code-components.tailwind.compile", error, "best-effort");
    return result("", truncate(unknownErrorMessage(error).split("\n")[0]!, 200, ""));
  }
}
