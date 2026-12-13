import { createRequire } from "node:module";
import path from "node:path";

import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";
import { MAX_COMPONENT_INPUTS } from "../design-system-components.js";
import { aliasPlugin, type PathAlias } from "./aliases.js";
import type { Framework } from "./framework.js";
import { MOUNT_KITS } from "./mounts.js";
import { compileTailwind } from "./tailwind.js";
import type { SheetFile } from "./tokens.js";
import { ownSvelte, sveltePlugin, type SvelteSupport } from "./svelte-bundle.js";
import { ownVue, vuePlugin, VUE_DEFINES, type VueSupport } from "./vue-bundle.js";
import { truncate } from "../../utils/text-utils.js";

/**
 * The browser bundle of a codebase's components: one self-contained script
 * assigning `window.<Namespace>` (each component by its name, `components`, and
 * `mount(element, name, props)` for a page to render one) and the stylesheet
 * the components import. Built by esbuild with no config file of the codebase
 * and no script of it run; the plugins are Mokun's own and a build has the one of
 * each single-file framework it holds entries of (`svelte-bundle.ts`,
 * `vue-bundle.ts`). Every file it reads must
 * sit inside the codebase or in the toolchain's own `node_modules`. The tool
 * is Mokun's own copy — never a package the codebase ships, which would run
 * its code in this process — and is optional: without it, or with a codebase
 * it cannot bundle, the components stay described. React is the codebase's own
 * when it ships one, else Mokun's copy, when there is one; Svelte and Vue are always
 * Mokun's copy, compiler and runtime alike. A codebase with several frameworks
 * gets one bundle whose `mount` dispatches by component (`mounts.ts`).
 */

/**
 * A bundle larger than this holds embedded fonts or media the components do not need.
 * @provenance cap
 */
const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;

const ASSET_LOADERS = Object.fromEntries(
  [
    ".svg",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".avif",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf"
  ].map((ext) => [ext, "dataurl"])
);

export interface BundleEntry {
  /** The export name on `window.<Namespace>`: a unique identifier. */
  key: string;
  /** Absolute path of the module. */
  file: string;
  /** The module's export holding the component (`default` for a default export). */
  exportName: string;
  framework: Framework;
}

export interface Bundle {
  js: string;
  css: string;
  /** Entries left out because their module did not bundle, with the reason. */
  failed: Map<string, string>;
  /** Per entry key: the codebase files it was built from, its own module first (`inputsOf`). */
  inputs: Map<string, string[]>;
  /** Set when `css` ends with the Tailwind CSS compiled from the codebase's entry sheet (or that compile failed: `error`). */
  tailwind?: { sheet: string; skipped: boolean; error?: string };
}

interface MetaInput {
  imports?: Array<{ path: string; external?: boolean }>;
}

interface EsbuildResult {
  outputFiles?: Array<{ path: string; text: string }>;
  metafile?: { inputs: Record<string, unknown> };
}

interface Esbuild {
  build(options: Record<string, unknown>): Promise<EsbuildResult>;
  transform?(code: string, options: { loader: "ts" }): Promise<{ code: string }>;
}

export interface Toolchain {
  esbuild: Esbuild;
  /** Folders esbuild also resolves bare packages from (Mokun's React, when the codebase has none). */
  nodePaths: string[];
  /** Mokun's Svelte, loaded the first time a build holds a Svelte entry; null: none, Svelte components stay described. */
  svelte?: SvelteSupport | null;
  /** Mokun's Vue, loaded the first time a build holds a Vue entry; null: none, Vue components stay described. */
  vue?: VueSupport | null;
}

/** Mokun's own bundler and React, or null when it ships none. */
export function ownToolchain(): Toolchain | null {
  try {
    const require = createRequire(import.meta.url);
    const esbuild = require("esbuild") as Esbuild;
    const nodePaths = ["react", "react-dom"].map((name) =>
      path.dirname(path.dirname(require.resolve(`${name}/package.json`)))
    );
    return { esbuild, nodePaths: [...new Set(nodePaths)] };
  } catch (error) {
    noteSuppressedError("design-code-components.toolchain", error, "probe");
    return null;
  }
}

/** The entry module: every component imported and exposed, plus `mount`. A React-only entry is the same text whatever else exists. */
export function entrySource(entries: readonly BundleEntry[]): string {
  const present = MOUNT_KITS.filter(([framework]) =>
    entries.some((entry) => entry.framework === framework)
  );
  const only = present.length === 1 ? present[0]![0] : null;
  const fnOf = (framework: Framework, name: string): string =>
    framework === "react" && only === "react" ? "mount" : `mount${name}`;
  const imports = entries.map(
    (entry, at) => `import * as m${at} from ${JSON.stringify(entry.file)};`
  );
  const members = entries.map(
    (entry, at) => `${entry.key}: m${at}[${JSON.stringify(entry.exportName)}]`
  );
  const named = entries.map(
    (entry, at) => `export const ${entry.key} = m${at}[${JSON.stringify(entry.exportName)}];`
  );
  const fns = present.map(([framework, kit]) => [framework, fnOf(framework, kit.name)] as const);
  const keys = (framework: Framework): string[] =>
    entries.filter((entry) => entry.framework === framework).map((entry) => entry.key);
  const fallback = (fns.find(([framework]) => framework === "react") ?? fns[fns.length - 1])?.[0];
  const dispatch = fns
    .filter(([framework]) => framework !== fallback)
    .map(([framework, fn]) => `${framework}Keys.has(name) ? ${fn}(element, name, props) : `);
  const fallbackFn = fns.find(([framework]) => framework === fallback)?.[1];
  return [
    ...present.flatMap(([, kit]) => kit.imports),
    ...imports,
    `export const components = { ${members.join(", ")} };`,
    ...named,
    ...present.map(([framework, kit]) => kit.define(fnOf(framework, kit.name))),
    ...(only === null
      ? [
          ...fns
            .filter(([framework]) => framework !== fallback)
            .map(
              ([framework]) =>
                `const ${framework}Keys = new Set(${JSON.stringify(keys(framework))});`
            ),
          `export function mount(element, name, props) {\n  return ${dispatch.join("")}${fallbackFn}(element, name, props);\n}\n`
        ]
      : only === "react"
        ? []
        : [`export const mount = ${fns[0]![1]};\n`])
  ].join("\n");
}

const inputPath = (input: string): string => input.replace(/^[\w-]+:/, "");

/**
 * The files each entry's module reaches through imports (stylesheets and
 * assets included), breadth-first from the module, as paths relative to the
 * codebase. Packages under `node_modules` and the toolchain's folders are not
 * the codebase's own and are left out.
 */
function inputsOf(
  graph: Record<string, unknown>,
  root: string,
  entries: readonly BundleEntry[]
): Map<string, string[]> {
  const relative = (abs: string): string => path.relative(root, abs).split(path.sep).join("/");
  const own = (key: string): boolean => {
    const rel = inputPath(key);
    return (
      !rel.startsWith("../") && !path.isAbsolute(rel) && !rel.split("/").includes("node_modules")
    );
  };
  const out = new Map<string, string[]>();
  for (const entry of entries) {
    const start = relative(entry.file);
    const seen = new Set<string>([start]);
    const queue = [start];
    for (let at = 0; at < queue.length && seen.size < MAX_COMPONENT_INPUTS; at += 1) {
      const meta = graph[queue[at]!] as MetaInput | undefined;
      for (const edge of meta?.imports ?? []) {
        if (edge.external || seen.has(edge.path) || !own(edge.path) || !(edge.path in graph))
          continue;
        seen.add(edge.path);
        queue.push(edge.path);
      }
    }
    out.set(entry.key, [...new Set([...seen].map(inputPath))].slice(0, MAX_COMPONENT_INPUTS));
  }
  return out;
}

/** Whether every input esbuild read lies inside the codebase or the toolchain's folders. */
function readsOnlyAllowed(
  inputs: Record<string, unknown>,
  root: string,
  nodePaths: readonly string[]
): boolean {
  const allowed = [root, ...nodePaths].map((dir) => path.resolve(dir) + path.sep);
  return Object.keys(inputs).every((input) => {
    const abs = path.resolve(root, input.replace(/^[\w-]+:/, ""));
    return allowed.some((dir) => abs.startsWith(dir));
  });
}

/** Mokun's support for `framework` in a build that holds entries of it; null for any other build. */
function supportFor<Support>(
  framework: Framework,
  entries: readonly BundleEntry[],
  given: Support | null | undefined,
  own: () => Support | null
): Support | null {
  if (!entries.some((entry) => entry.framework === framework)) return null;
  const support = given === undefined ? own() : given;
  if (!support) throw new Error(`${framework} is not available to build it`);
  return support;
}

async function bundleOnce(
  tool: Toolchain,
  root: string,
  entries: readonly BundleEntry[],
  namespace: string,
  aliases: readonly PathAlias[]
): Promise<{ js: string; css: string; inputs: Map<string, string[]> }> {
  const svelte = supportFor("svelte", entries, tool.svelte, ownSvelte);
  const vue = supportFor("vue", entries, tool.vue, ownVue);
  const nodePaths = [
    ...new Set([...tool.nodePaths, ...[svelte, vue].flatMap((s) => (s ? [s.nodeModules] : []))])
  ];
  const transform = tool.esbuild.transform?.bind(tool.esbuild);
  const plugins = [
    ...(aliases.length > 0 ? [aliasPlugin(root, aliases)] : []),
    ...(svelte ? [sveltePlugin(svelte, root, [root, ...nodePaths], transform)] : []),
    ...(vue ? [vuePlugin(vue, root, [root, ...nodePaths], transform)] : [])
  ];
  const result = await tool.esbuild.build({
    stdin: {
      contents: entrySource(entries),
      resolveDir: root,
      sourcefile: "mokun-components.js",
      loader: "js"
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: namespace,
    platform: "browser",
    target: "es2020",
    jsx: "automatic",
    minify: true,
    legalComments: "none",
    outdir: path.join(root, ".mokun-bundle"),
    absWorkingDir: root,
    nodePaths,
    ...(plugins.length > 0
      ? { plugins, ...(svelte ? { conditions: ["svelte", "browser", "production"] } : {}) }
      : {}),
    loader: ASSET_LOADERS,
    define: { "process.env.NODE_ENV": '"production"', ...(vue ? VUE_DEFINES : {}) },
    metafile: true,
    logLevel: "silent"
  });
  if (!readsOnlyAllowed(result.metafile?.inputs ?? {}, root, nodePaths)) {
    throw new Error("a module reaches outside the source");
  }
  const files = result.outputFiles ?? [];
  const js = files.find((file) => file.path.endsWith(".js"))?.text;
  if (js === undefined) throw new Error("the bundler produced no script");
  const css = files.find((file) => file.path.endsWith(".css"))?.text ?? "";
  if (js.length + css.length > MAX_BUNDLE_BYTES)
    throw new Error("the bundle is larger than the size limit");
  return { js, css, inputs: inputsOf(result.metafile?.inputs ?? {}, root, entries) };
}

/** The first thing that went wrong, on one line: a bundler failure lists its messages, its own summary names no cause. */
function firstLine(error: unknown): string {
  const failure = asRecord(error)?.errors;
  const first = Array.isArray(failure) ? asRecord(failure[0])?.text : undefined;
  const text = typeof first === "string" ? first : unknownErrorMessage(error);
  return truncate(text.split("\n")[0]!, 200, "");
}

/**
 * The Tailwind CSS the finished script needs, appended to the stylesheet, and
 * the sheets it came from added to every entry's inputs (after the entry's own
 * modules, which give way when the cap is reached). A failed compile leaves the
 * bundle as it was.
 */
async function withTailwind(
  bundle: Bundle,
  root: string,
  entries: readonly BundleEntry[],
  aliases: readonly PathAlias[],
  sheets: readonly SheetFile[]
): Promise<Bundle> {
  const result = await compileTailwind({
    root,
    sheets,
    components: entries.map((entry) => path.relative(root, entry.file).split(path.sep).join("/")),
    js: bundle.js,
    aliases
  });
  if (!result) return bundle;
  const css = result.css ? [bundle.css, result.css].filter(Boolean).join("\n") : bundle.css;
  const tooLarge = bundle.js.length + css.length > MAX_BUNDLE_BYTES;
  const error =
    result.error ?? (tooLarge ? "the stylesheet is larger than the size limit" : undefined);
  const inputs = new Map(
    [...bundle.inputs].map(([key, own]) => [
      key,
      [
        ...own
          .filter((file) => !result.files.includes(file))
          .slice(0, Math.max(0, MAX_COMPONENT_INPUTS - result.files.length)),
        ...result.files
      ]
    ])
  );
  return {
    ...bundle,
    css: error ? bundle.css : css,
    inputs,
    tailwind: { sheet: result.sheet, skipped: result.skipped, ...(error ? { error } : {}) }
  };
}

/**
 * Bundle `entries` under the namespace, with the Tailwind CSS of the codebase's
 * entry sheet from `sheets` when it has one. When the whole set does not build,
 * each entry is tried alone, the ones that fail are named in `failed`, and the
 * rest are bundled again. Null when nothing bundles.
 */
export async function buildBundle(
  tool: Toolchain,
  root: string,
  entries: readonly BundleEntry[],
  namespace: string,
  aliases: readonly PathAlias[] = [],
  sheets: readonly SheetFile[] = []
): Promise<Bundle | null> {
  const bundle = await buildEntries(tool, root, entries, namespace, aliases);
  return bundle ? withTailwind(bundle, root, entries, aliases, sheets) : null;
}

async function buildEntries(
  tool: Toolchain,
  root: string,
  entries: readonly BundleEntry[],
  namespace: string,
  aliases: readonly PathAlias[]
): Promise<Bundle | null> {
  if (entries.length === 0) return null;
  try {
    return { ...(await bundleOnce(tool, root, entries, namespace, aliases)), failed: new Map() };
  } catch (error) {
    noteSuppressedError("design-code-components.bundle", error, "best-effort");
  }
  const failed = new Map<string, string>();
  const kept: BundleEntry[] = [];
  for (const entry of entries) {
    try {
      await bundleOnce(tool, root, [entry], namespace, aliases);
      kept.push(entry);
    } catch (error) {
      failed.set(entry.key, firstLine(error));
    }
  }
  if (kept.length === 0) return null;
  try {
    return { ...(await bundleOnce(tool, root, kept, namespace, aliases)), failed };
  } catch (error) {
    noteSuppressedError("design-code-components.bundle", error, "best-effort");
    return null;
  }
}
