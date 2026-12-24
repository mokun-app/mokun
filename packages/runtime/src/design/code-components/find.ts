import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { jsonrepair } from "jsonrepair";

import { findWorkspaceFiles, isTestFilePath } from "../../tools/workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";
import type { ComponentProp } from "../design-system-components.js";
import { aliasTarget, readPathAliases, type PathAlias } from "./aliases.js";
import type { JsxNode } from "./jsx.js";
import { parseModule, type ParsedModule } from "./parse.js";
import { frameworkOf, isSingleFileComponent, reexportedName, type Framework } from "./framework.js";
import { parseSvelteModule } from "./svelte.js";
import { parseVueModule } from "./vue.js";

/**
 * Which components of a React, Svelte or Vue codebase are its library. The rule is
 * structural, from what the code says about itself:
 *
 * - a component is an exported capitalized function whose body writes JSX
 *   (`parse.ts`);
 * - it belongs to the library when the codebase exposes it — a package entry
 *   (`exports`, `main`, `module`, `source` of a `package.json`) or any barrel
 *   (`index.*`) re-exports it, following `export … from` chains — or when at
 *   least two other files import its module (a shared piece, not a page);
 * - a `.svelte` or `.vue` file is a component of its own (`svelte.ts`,
 *   `vue.ts`), library by the same rules: a package entry (`svelte`, `exports`
 *   conditions, `main`…) or a barrel re-exports it, or two other modules
 *   import it;
 * - tests, stories and declaration files are not read.
 *
 * Only `.tsx` / `.jsx` / `.svelte` / `.vue` modules, barrels and package entries are parsed, within
 * count and size budgets. A section is the first folder below the folder all
 * components share, unless that folder only wraps one component.
 */

/**
 * Source files listed in a codebase; a monorepo larger than this is read in directory order.
 * @provenance cap
 */
const MAX_LISTED_FILES = 6_000;
/**
 * Modules parsed.
 * @provenance cap
 */
const MAX_PARSED_MODULES = 1_500;
/**
 * A module larger than this is a generated or vendored file, not a component.
 * @provenance cap
 */
const MAX_MODULE_BYTES = 256 * 1024;
/**
 * Components kept for the import: files, snippets and pictures are written for each.
 * @provenance cap
 */
export const MAX_CODE_COMPONENTS = 60;
/**
 * Importing modules that make a non-exposed component a shared piece.
 * @provenance design
 */
const SHARED_FAN_IN = 2;

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|svelte|vue)$/i;
const COMPONENT_FILE = /\.(?:[jt]sx|svelte|vue)$/i;
const BARREL_FILE = /(?:^|\/)index\.[cm]?[jt]sx?$/i;
/** Declaration, story and generated-code suffixes are not components. */
const SKIPPED_FILE = /\.(?:d|stories|story|config)\.(?:[cm]?[jt]sx?|svelte|vue)$/i;
const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs"];

export interface ComponentCandidate {
  name: string;
  /** Path of its module relative to the codebase root, `/`-separated. */
  file: string;
  exportedAs: string[];
  /** The framework its module is written for. */
  framework: Framework;
  props: ComponentProp[];
  markup: JsxNode[];
  exposed: boolean;
  fanIn: number;
  section?: string;
}

export interface FoundComponents {
  /** Chosen components in listing order, at most `MAX_CODE_COMPONENTS`. */
  components: ComponentCandidate[];
  /** Components the codebase had to offer before the cap. */
  total: number;
  /** Relative style sheets each module imports, by module path. */
  styleImports: ReadonlyMap<string, string[]>;
  /** Every listed file of the codebase (relative paths), for the callers that read more of it. */
  files: readonly string[];
  /** The path aliases its imports use, for the bundler. */
  aliases: readonly PathAlias[];
}

interface Module {
  file: string;
  parsed: ParsedModule;
}

async function readCapped(abs: string): Promise<string | null> {
  try {
    const info = await stat(abs);
    return info.isFile() && info.size <= MAX_MODULE_BYTES ? await readFile(abs, "utf8") : null;
  } catch (error) {
    noteSuppressedError("design-code-components.read", error, "probe");
    return null;
  }
}

async function readJson(abs: string): Promise<Record<string, unknown> | null> {
  const text = await readCapped(abs);
  if (text === null) return null;
  try {
    return asRecord(JSON.parse(jsonrepair(text))) ?? null;
  } catch (error) {
    noteSuppressedError("design-code-components.json", error, "probe");
    return null;
  }
}

/** Every string below a `package.json` entry field, depth-bounded. */
function targetsOf(value: unknown, depth = 0): string[] {
  if (typeof value === "string") return [value];
  if (depth > 4 || value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap((entry) => targetsOf(entry, depth + 1));
}

const withoutExtension = (file: string): string => file.replace(/\.[cm]?[jt]sx?$|\.d\.ts$/i, "");

/** The source files a built path (`./dist/index.js`) stands for: the same relative stem below any folder of the package. */
function sourceFor(target: string, packageDir: string, files: ReadonlySet<string>): string[] {
  const clean = path.posix.normalize(target.replace(/^\.\//, ""));
  const inPackage = (file: string): string => path.posix.join(packageDir, file);
  const direct = EXTENSIONS.map((ext) => inPackage(withoutExtension(clean) + ext)).concat(
    inPackage(clean)
  );
  const hit = direct.find((candidate) => files.has(candidate));
  if (hit) return [hit];
  const rest = withoutExtension(clean.split("/").slice(1).join("/"));
  if (!rest) return [];
  const prefix = packageDir === "." ? "" : `${packageDir}/`;
  const found = [...files].filter(
    (file) =>
      file.startsWith(prefix) &&
      !file.includes("/node_modules/") &&
      EXTENSIONS.some((ext) => file.endsWith(`/${rest}${ext}`))
  );
  return found.sort((a, b) => a.length - b.length).slice(0, 1);
}

async function packageEntries(root: string, files: ReadonlySet<string>): Promise<Set<string>> {
  const entries = new Set<string>();
  const manifests = [...files].filter((file) => path.posix.basename(file) === "package.json");
  for (const manifest of manifests.slice(0, 60)) {
    const json = await readJson(path.join(root, manifest));
    if (!json) continue;
    const dir = path.posix.dirname(manifest);
    for (const field of ["exports", "main", "module", "source", "svelte"]) {
      for (const target of targetsOf(json[field])) {
        if (target.startsWith("./") || !target.startsWith("/")) {
          for (const file of sourceFor(target, dir, files)) entries.add(file);
        }
      }
    }
  }
  return entries;
}

function resolveSpecifier(
  importer: string,
  specifier: string,
  files: ReadonlySet<string>,
  aliases: readonly PathAlias[]
): string | undefined {
  let base: string | undefined;
  if (specifier.startsWith(".")) base = path.posix.join(path.posix.dirname(importer), specifier);
  else base = aliasTarget(aliases, importer, specifier);
  if (base === undefined) return undefined;
  const stem = withoutExtension(base);
  for (const candidate of [
    base,
    ...EXTENSIONS.map((ext) => stem + ext),
    ...EXTENSIONS.map((ext) => `${base}/index${ext}`)
  ]) {
    if (files.has(candidate)) return candidate;
  }
  return undefined;
}

/** The (module, component name) pairs a root module exposes, following re-exports. */
function exposedFrom(
  start: string,
  modules: ReadonlyMap<string, Module>,
  resolve: (importer: string, specifier: string) => string | undefined
): Set<string> {
  const exposed = new Set<string>();
  const visited = new Set<string>();
  const visit = (file: string, wanted: ReadonlySet<string> | null): void => {
    const key = `${file}\0${wanted ? [...wanted].sort().join(",") : "*"}`;
    if (visited.has(key) || visited.size > 4_000) return;
    visited.add(key);
    const module = modules.get(file);
    if (!module) return;
    for (const component of module.parsed.components) {
      if (component.exportedAs.some((name) => !wanted || wanted.has(name))) {
        exposed.add(`${file}\0${component.name}`);
      }
    }
    for (const reexport of module.parsed.reexports) {
      const target = resolve(file, reexport.from);
      if (!target) continue;
      if (reexport.names === null) {
        visit(target, wanted);
        continue;
      }
      const through = reexport.names.filter((name) => !wanted || wanted.has(name.exported));
      if (through.length > 0) visit(target, new Set(through.map((name) => name.imported)));
    }
  };
  visit(start, null);
  return exposed;
}

function sectionsOf(components: ComponentCandidate[]): void {
  const dirs = components.map((component) => path.posix.dirname(component.file).split("/"));
  const common: string[] = [];
  const first = dirs[0];
  if (!first) return;
  for (const [at, segment] of first.entries()) {
    if (dirs.every((dir) => dir[at] === segment)) common.push(segment);
    else break;
  }
  for (const component of components) {
    const below = path.posix.dirname(component.file).split("/")[common.length];
    const wraps = below !== undefined && below.toLowerCase() === component.name.toLowerCase();
    if (below && !wraps) component.section = below;
  }
}

const parseSingleFile = (file: string, source: string): ParsedModule | null =>
  frameworkOf(file) === "vue" ? parseVueModule(file, source) : parseSvelteModule(file, source);

/** The library components of the codebase under `root`; empty when it holds none. */
export async function findComponents(root: string): Promise<FoundComponents> {
  const listed = await findWorkspaceFiles({
    workspaceRoot: root,
    limit: MAX_LISTED_FILES,
    filePattern:
      /(?:\.[cm]?[jt]sx?|\.svelte|\.vue|^package\.json|^[tj]sconfig(?:\.[\w-]+)?\.json)$/i
  });
  const files = new Set(listed);
  const aliases = await readPathAliases(files, (file) => readJson(path.join(root, file)));
  const resolve = (importer: string, specifier: string) =>
    resolveSpecifier(importer, specifier, files, aliases);
  const entries = await packageEntries(root, files);
  const modules = new Map<string, Module>();
  for (const file of [...files].sort()) {
    if (modules.size >= MAX_PARSED_MODULES) break;
    if (!SOURCE_FILE.test(file) || isTestFilePath(file) || SKIPPED_FILE.test(file)) continue;
    const wanted = COMPONENT_FILE.test(file) || BARREL_FILE.test(file) || entries.has(file);
    if (!wanted) continue;
    const source = await readCapped(path.join(root, file));
    const parsed =
      source === null
        ? null
        : isSingleFileComponent(file)
          ? parseSingleFile(file, source)
          : await parseModule(file, source);
    if (parsed) modules.set(file, { file, parsed });
  }
  const importers = new Map<string, Set<string>>();
  const styleImports = new Map<string, string[]>();
  for (const [file, { parsed }] of modules) {
    const isBarrel = BARREL_FILE.test(file);
    for (const specifier of parsed.imports) {
      if (/\.(?:css|scss|sass|less)$/i.test(specifier)) {
        const local = specifier.startsWith(".")
          ? path.posix.join(path.posix.dirname(file), specifier)
          : undefined;
        if (local) styleImports.set(file, [...(styleImports.get(file) ?? []), local]);
        continue;
      }
      const target = resolve(file, specifier);
      if (!target || target === file || isBarrel) continue;
      importers.set(target, (importers.get(target) ?? new Set()).add(file));
    }
  }
  const roots = [...modules.keys()].filter((file) => entries.has(file) || BARREL_FILE.test(file));
  const exposed = new Set(roots.flatMap((file) => [...exposedFrom(file, modules, resolve)]));
  const candidates: ComponentCandidate[] = [];
  for (const [file, { parsed }] of modules) {
    for (const component of parsed.components) {
      const fanIn = importers.get(file)?.size ?? 0;
      const isExposed = exposed.has(`${file}\0${component.name}`);
      if (component.exportedAs.length === 0 || (!isExposed && fanIn < SHARED_FAN_IN)) continue;
      candidates.push({
        name:
          (isSingleFileComponent(file) && reexportedName(file, modules, resolve)) || component.name,
        file,
        exportedAs: component.exportedAs,
        framework: frameworkOf(file),
        props: component.props,
        markup: component.markup,
        exposed: isExposed,
        fanIn
      });
    }
  }
  candidates.sort(
    (a, b) =>
      Number(b.exposed) - Number(a.exposed) ||
      b.fanIn - a.fanIn ||
      a.file.localeCompare(b.file) ||
      a.name.localeCompare(b.name)
  );
  const components = candidates.slice(0, MAX_CODE_COMPONENTS);
  sectionsOf(components);
  return { components, total: candidates.length, styleImports, files: [...files], aliases };
}
