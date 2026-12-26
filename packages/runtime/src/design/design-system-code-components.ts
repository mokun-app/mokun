import { readFile } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import {
  buildBundle,
  ownToolchain,
  type Bundle,
  type BundleEntry,
  type Toolchain
} from "./code-components/bundle.js";
import {
  findComponents,
  type ComponentCandidate,
  type FoundComponents
} from "./code-components/find.js";
import { bundleDeclarations } from "./code-components/declarations.js";
import { describeMarkup } from "./code-components/html.js";
import { readInputs } from "./code-components/inputs.js";
import { componentReadme, systemReadme } from "./code-components/readme.js";
import {
  renderComponents,
  type RenderInput,
  type RenderedComponent
} from "./code-components/render.js";
import { renderRequest } from "./code-components/samples.js";
import {
  readCodeTokens,
  readSheetFiles,
  tokenSheets,
  type CodeTokens,
  type SheetFile
} from "./code-components/tokens.js";
import { codeWarnings } from "./code-components/warnings.js";
import { stampRoots } from "./design-component-mark.js";
import { formatHtml } from "./design-html-format.js";
import {
  COMPONENTS_FILE,
  type ComponentEntry,
  type ComponentInput
} from "./design-system-components.js";
import type { DesignWarning } from "./design-warning.js";
import { SlugRegistry } from "./fig-slug.js";

/**
 * The components of a React, Svelte or Vue codebase as a design system's components: the
 * same `components.json` the PowerPoint importer writes and the notice and the
 * kit-use check read (`design-system-components.ts`), one entry per component
 * found by `code-components/find.ts`:
 *
 * - `components/<id>.html` — the snippet, `data-component` on its top-level
 *   elements. Rendered when the source can be bundled and a browser is there
 *   (the real component, mounted with sample props, one element per variant of
 *   its first literal-union prop); otherwise the static markup its source
 *   writes, noted as described.
 * - `components/<id>.png` — the picture of the render (rendered ones only).
 * - `components/bundle.js` + `bundle.css` — the browser bundle every rendered
 *   component came from: `window.<Namespace>` holds each component and
 *   `mount(element, name, props)`; `bundle.d.ts` types them from the props
 *   their sources declare.
 * - `components/<id>.md` — the component's README: source, props, variants,
 *   the sample props of its picture, how a page mounts it, the files it was
 *   built from. The catalog entry records those files with their hashes
 *   (`inputs`): a component is stale when one of them changed.
 * - `tokens.json` — the codebase's stylesheet tokens with usage notes and
 *   contrast flags (`code-components/tokens.ts`).
 *
 * Read-only on the codebase: nothing is installed or run from it, and the
 * browser that renders the bundle is offline.
 */

const DIR = "components";
const encoder = new TextEncoder();
const RESERVED_KEYS = new Set(["components", "mount", "React", "Boundary"]);

export interface CodeComponentsInput {
  /** Absolute path of the codebase (the root of the source). */
  root: string;
  /** Mokun's bundler; defaults to the one it ships. Null: nothing is bundled. */
  toolchain?: Toolchain | null;
  /** The renderer (tests replace the browser). */
  render?: (input: RenderInput) => Promise<Map<string, RenderedComponent> | null>;
  /**
   * Incremental run over a catalog a design already holds: only the
   * components `entries` list are read and bundled (the bundle is one file),
   * and only the ids in `rebuild` are rendered and returned, under the ids the
   * catalog gave them.
   */
  resync?: { entries: readonly ComponentEntry[]; rebuild: ReadonlySet<string> };
}

export interface CodeComponents {
  files: Map<string, Uint8Array>;
  index: ComponentEntry[];
  warnings: DesignWarning[];
  /** `window.<name>` of the bundle, when one was written. */
  namespace: string | null;
  rendered: number;
  described: number;
  tokens: CodeTokens | null;
  /** Set when `bundle.css` ends with Tailwind CSS compiled from `sheet`, or that compile failed (`error`). */
  tailwind?: NonNullable<Bundle["tailwind"]>;
  /** README text for the draft folder. */
  readme: string;
}

const kebab = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2");

async function namespaceOf(root: string): Promise<string> {
  let name = path.basename(root);
  try {
    const manifest = asRecord(JSON.parse(await readFile(path.join(root, "package.json"), "utf8")));
    if (typeof manifest?.name === "string") name = manifest.name;
  } catch (error) {
    // No readable manifest at the root: the folder's name serves.
    noteSuppressedError("design-system-code-components.namespace", error, "probe");
  }
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const pascal = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  return /^[A-Za-z]/.test(pascal) ? pascal : "Components";
}

/** Unique export keys: the component's name, suffixed when taken or reserved. */
function keysOf(components: readonly ComponentCandidate[]): string[] {
  const taken = new Set(RESERVED_KEYS);
  return components.map((component) => {
    let key = component.name;
    for (let n = 2; taken.has(key); n += 1) key = `${component.name}${n}`;
    taken.add(key);
    return key;
  });
}

const exportOf = (component: ComponentCandidate): string =>
  component.exportedAs.includes(component.name)
    ? component.name
    : (component.exportedAs[0] ?? "default");

interface Snippet {
  html: string;
  picture?: Uint8Array;
  notes: string[];
  rendered: boolean;
  /** Why a described snippet was not rendered. */
  reason: string;
}

export const DESCRIBED_NOTE =
  "described from the source: the markup, classes and text its function writes; props, state and styles computed at run time are not shown";

export const RENDERED_NOTE = "rendered from the source in a browser with sample props";

/** The catalog entry of a snippet the browser rendered (a described one carries `DESCRIBED_NOTE`). */
export const isRenderedEntry = (entry: Pick<ComponentEntry, "notes">): boolean =>
  entry.notes.includes(RENDERED_NOTE);

/** Why a component has no render: its own error, else `why`. */
const reasonOf = (result: RenderedComponent | undefined, why: string): string =>
  result?.error ? `not rendered: ${result.error.slice(0, 160)}` : why;

function snippetOf(
  component: ComponentCandidate,
  id: string,
  result: RenderedComponent | undefined,
  why: string
): Snippet | null {
  if (result && result.variants.length > 0) {
    const html = result.variants
      .map((variant) => stampRoots(variant.html, id, variant.label ?? undefined))
      .join("\n");
    return {
      html,
      ...(result.picture ? { picture: result.picture } : {}),
      notes: [RENDERED_NOTE],
      rendered: true,
      reason: ""
    };
  }
  const described = describeMarkup(component.markup, component.name);
  if (!described) return null;
  const reason = reasonOf(result, why);
  return {
    html: stampRoots(described, id),
    notes: [DESCRIBED_NOTE, ...(reason ? [reason] : [])],
    rendered: false,
    reason
  };
}

/** What the bundler and the browser made of the components, and why a component has no render. */
interface Prepared {
  bundle: Bundle | null;
  renders: Map<string, RenderedComponent> | null;
  /** Why nothing was rendered, when nothing was. */
  why: string;
}

async function prepare(
  input: CodeComponentsInput,
  found: FoundComponents,
  keys: readonly string[],
  namespace: string,
  sheets: readonly SheetFile[],
  /** The keys to render; every key when absent. */
  wanted?: ReadonlySet<string>
): Promise<Prepared> {
  const tool = input.toolchain === undefined ? ownToolchain() : input.toolchain;
  if (!tool) return { bundle: null, renders: null, why: "no bundler is available to render it" };
  const entries: BundleEntry[] = found.components.map((component, at) => ({
    key: keys[at]!,
    file: path.join(input.root, component.file),
    exportName: exportOf(component),
    framework: component.framework
  }));
  const bundle = await buildBundle(tool, input.root, entries, namespace, found.aliases, sheets);
  if (!bundle) return { bundle, renders: null, why: "not bundled: the source did not build" };
  const requests = found.components.flatMap((component, at) =>
    bundle.failed.has(keys[at]!) || (wanted && !wanted.has(keys[at]!))
      ? []
      : [renderRequest(keys[at]!, component.name, component.props)]
  );
  const renders = await (input.render ?? renderComponents)({
    namespace,
    js: bundle.js,
    css: bundle.css,
    contextCss: tokenSheets(sheets.map((sheet) => sheet.text)).join("\n"),
    requests
  });
  return { bundle, renders, why: renders ? "" : "no browser is available to render it" };
}

function entryOf(
  component: ComponentCandidate,
  id: string,
  snippet: Snippet,
  inputs: ComponentInput[]
): ComponentEntry {
  return {
    id,
    title: component.name,
    ...(component.section ? { section: component.section } : {}),
    layout: "",
    ...(snippet.picture ? { picture: `${DIR}/${id}.png` } : {}),
    html: `${DIR}/${id}.html`,
    contains: { text: 0, shapes: 0, pictures: 0, icons: [], tables: 0, charts: 0, groups: 0 },
    notes: snippet.notes,
    source: component.file,
    props: component.props,
    ...(inputs.length > 0 ? { inputs } : {})
  };
}

/** The browser bundle every rendered component came from, with its declarations. */
function addBundleFiles(
  out: CodeComponents,
  bundle: Bundle,
  namespace: string,
  components: readonly ComponentCandidate[],
  keys: readonly string[]
): void {
  out.files.set(`${DIR}/bundle.js`, encoder.encode(bundle.js));
  out.files.set(`${DIR}/bundle.css`, encoder.encode(bundle.css));
  out.namespace = namespace;
  if (bundle.tailwind) out.tailwind = bundle.tailwind;
  const declared = components.flatMap((component, at) =>
    bundle.failed.has(keys[at]!) ? [] : [{ key: keys[at]!, props: component.props }]
  );
  out.files.set(`${DIR}/bundle.d.ts`, encoder.encode(bundleDeclarations(namespace, declared)));
}

/** One README per catalog entry; `built` pairs with `out.index` in order. */
function addReadmes(
  out: CodeComponents,
  built: ReadonlyArray<{ component: ComponentCandidate; key: string }>,
  bundle: Bundle | null
): void {
  for (const [at, { component, key }] of built.entries()) {
    const entry = out.index[at]!;
    const mounted = out.namespace !== null && !bundle?.failed.has(key);
    const readme = componentReadme({
      entry,
      mountKey: mounted ? key : null,
      namespace: out.namespace,
      exportName: exportOf(component)
    });
    entry.readme = `${DIR}/${entry.id}.md`;
    out.files.set(entry.readme, encoder.encode(readme));
  }
}

/** The components of the codebase under `root` as design-system files; null when it holds no component (its tokens are only read along with components). */
export async function codeComponentFiles(
  input: CodeComponentsInput
): Promise<CodeComponents | null> {
  const all = await findComponents(input.root);
  const entries = input.resync?.entries;
  const ofCandidate = (component: ComponentCandidate): ComponentEntry | undefined =>
    entries?.find((entry) => entry.source === component.file && entry.title === component.name);
  const found: FoundComponents = entries
    ? { ...all, components: all.components.filter((component) => ofCandidate(component)) }
    : all;
  if (found.components.length === 0) return null;
  const sheets = await readSheetFiles(input.root);
  const tokens = readCodeTokens(sheets.map((sheet) => sheet.text));
  const out: CodeComponents = {
    files: new Map(),
    index: [],
    warnings: [],
    namespace: null,
    rendered: 0,
    described: 0,
    tokens,
    readme: ""
  };
  const keys = keysOf(found.components);
  const ids = new SlugRegistry();
  const rebuild = input.resync?.rebuild;
  const idOf = (component: ComponentCandidate): string =>
    ofCandidate(component)?.id ?? ids.take(kebab(component.name), "component");
  const wanted = rebuild
    ? new Set(found.components.flatMap((c, at) => (rebuild.has(idOf(c)) ? [keys[at]!] : [])))
    : undefined;
  const namespace = await namespaceOf(input.root);
  const { bundle, renders, why } = await prepare(input, found, keys, namespace, sheets, wanted);
  const reasons: string[] = [];
  const dropped: string[] = [];
  const hashes = new Map<string, string | null>();
  const built: Array<{ component: ComponentCandidate; key: string }> = [];
  for (const [at, component] of found.components.entries()) {
    const id = idOf(component);
    const key = keys[at]!;
    if (wanted && !wanted.has(key)) continue;
    const failure = bundle?.failed.get(key);
    const unrendered = failure ? `not bundled: ${failure}` : why;
    const snippet = snippetOf(component, id, renders?.get(key), unrendered);
    if (!snippet) {
      dropped.push(reasonOf(renders?.get(key), unrendered));
      continue;
    }
    out.files.set(`${DIR}/${id}.html`, encoder.encode(`${formatHtml(snippet.html)}\n`));
    if (snippet.picture) out.files.set(`${DIR}/${id}.png`, snippet.picture);
    out.rendered += snippet.rendered ? 1 : 0;
    out.described += snippet.rendered ? 0 : 1;
    if (snippet.reason) reasons.push(snippet.reason);
    const files = bundle?.inputs.get(key) ?? [component.file];
    out.index.push(entryOf(component, id, snippet, readInputs(input.root, files, hashes)));
    built.push({ component, key });
  }
  if (bundle && out.rendered > 0) addBundleFiles(out, bundle, namespace, found.components, keys);
  addReadmes(out, built, bundle);
  if (out.index.length > 0) {
    out.files.set(COMPONENTS_FILE, encoder.encode(`${JSON.stringify(out.index, null, 2)}\n`));
  }
  if (tokens)
    out.files.set("tokens.json", encoder.encode(`${JSON.stringify(tokens.json, null, 2)}\n`));
  out.warnings.push(
    ...codeWarnings({
      kept: found.components.length,
      total: found.total,
      described: out.described,
      listed: out.index.length,
      reason: reasons[0] ?? "",
      dropped,
      tailwind: out.tailwind
    })
  );
  out.readme = systemReadme(input.root, out, found.total);
  return out;
}
