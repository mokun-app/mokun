import { findWorkspaceFiles, isTestFilePath } from "../tools/workspace/workspace-scan-utils.js";
import { readInputs } from "./code-components/inputs.js";
import { stampRoots } from "./design-component-mark.js";
import { formatHtml } from "./design-html-format.js";
import {
  COMPONENTS_FILE,
  type ComponentEntry,
  type ComponentProp,
  type ComponentTokenUse
} from "./design-system-components.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import { SlugRegistry } from "./fig-slug.js";
import { nativeReadme } from "./native-components/readme.js";
import {
  referencePictures,
  type FoundPictures,
  type PreviewRenderer
} from "./native-components/pictures.js";
import {
  readSwiftCodebase,
  type SwiftCodebase,
  type View
} from "./native-components/read-codebase.js";
import { exprText, walk, type Expr } from "./native-components/swift-expr.js";
import { findParityTests, planTokens, type TokenPlan } from "./native-components/token-plan.js";
import { createTokenIndex, type NativeToken, type TokenIndex } from "./native-components/tokens.js";
import { tokensDocument, type TokensDocument } from "./native-components/tokens-document.js";
import type { ViewContext } from "./native-components/view-context.js";
import { recreateView } from "./native-components/view-html.js";
import {
  kebab,
  readModuleTokens,
  webTokensFromJson,
  type WebToken
} from "./native-components/web-tokens.js";

/**
 * The views of a SwiftUI codebase as a design system's components. A native
 * view cannot run in a page, so the import writes a maintained web
 * recreation of each — one snippet whose CSS reads the custom properties of
 * the tokens the code declares (`Theme.ink` → `--theme-ink`, with the value
 * as fallback) — and records, per component, the Swift file it mirrors and
 * the token values it uses. The same `components.json` the web importer and
 * the PowerPoint importer write carries them (`platform: "swiftui"`), so the
 * listing, the kit-use check and the staleness check need no second model.
 *
 * - `components/<id>.html` — the recreation, `data-component` on its roots.
 * - `components/<id>.md` — the recreation's README: source, props, tokens,
 *   what was not reproduced, the files it was built from.
 * - `components/<id>.png` — a picture of the REAL component, when one exists
 *   (a user-supplied or snapshot-test image, or a renderer the caller runs);
 *   otherwise the import says no picture was taken.
 * - `tokens.json` / `tokens.css` — the exact tokens read from the code. When
 *   a web client of the same repo declares the same values (a parity test
 *   reads both files, or enough same-named tokens are identical), they are one
 *   set under the web client's names; the rest keep a native name.
 *
 * Read-only on the codebase: nothing is built, installed or run from it.
 */

const DIR = "components";
const PLATFORM = "swiftui";
const SECTION = "SwiftUI recreations";
const encoder = new TextEncoder();

/**
 * Views kept for the import: files, snippets and pictures are written for each.
 * @provenance cap
 */
export const MAX_NATIVE_COMPONENTS = 60;
/**
 * Tokens written.
 * @provenance cap
 */
const MAX_NATIVE_TOKENS = 400;
/**
 * Files listed in the web client of a repo that also has a native one.
 * @provenance cap
 */
const MAX_WEB_FILES = 20_000;
/**
 * Views that use a view make it a shared piece rather than a screen.
 * @provenance design
 */
const SHARED_FAN_IN = 2;

export const RECREATION_NOTE =
  "recreation for the web, written from the SwiftUI source: not a screenshot, and platform behavior (default styles, text styles, symbols) is not reproduced";

export interface NativeComponentsInput {
  /** Absolute path of the codebase. */
  root: string;
  /** The web importer's `tokens.json` of the same repo, to decide whether the clients share tokens. */
  webTokens?: Record<string, unknown> | null;
  /** Component ids already taken (by the web components of the same catalog). */
  takenIds?: Iterable<string>;
  /** Renders the real view to a picture; absent by default (see `native-components/pictures.ts`). */
  render?: PreviewRenderer;
  /** An absolute folder of PNGs named after the views. */
  picturesDir?: string;
  /** Incremental run over a catalog: only these entries' views are read, only `rebuild` is written. */
  resync?: { entries: readonly ComponentEntry[]; rebuild: ReadonlySet<string> };
}

export interface NativeComponents {
  files: Map<string, Uint8Array>;
  index: ComponentEntry[];
  warnings: DesignWarning[];
  /** Components that got a reference picture. */
  pictures: number;
  tokens: TokensDocument | null;
  plan: TokenPlan | null;
  /** Lines for the draft's README. */
  readme: string[];
}

const nativeUrl = (token: NativeToken): string => `${token.owner}.${token.name}`;

/** Names the views call, anywhere in their bodies. */
function calledViews(view: View): Set<string> {
  const names = new Set<string>();
  const visit = (expr: Expr): void => {
    if (expr.k === "call" && expr.fn.k === "path" && expr.fn.parts.length === 1)
      names.add(expr.fn.parts[0]!);
  };
  for (const statement of [...view.body, ...[...view.helpers.values()].flat()])
    walk(statement, visit);
  return names;
}

/** The views that are the codebase's library: public, previewed, or used by two other views. */
function libraryViews(code: SwiftCodebase): View[] {
  const fanIn = new Map<string, number>();
  for (const view of code.views) {
    for (const name of calledViews(view))
      if (name !== view.name) fanIn.set(name, (fanIn.get(name) ?? 0) + 1);
  }
  return code.views.filter(
    (view) =>
      view.isPublic || code.samples.has(view.name) || (fanIn.get(view.name) ?? 0) >= SHARED_FAN_IN
  );
}

/** Token candidates that are design tokens: every color, and a number that some view reads. */
function designTokens(
  code: SwiftCodebase,
  all: readonly NativeToken[],
  reads: (expr: Expr) => NativeToken | null
): NativeToken[] {
  const referenced = new Set<string>();
  const visit = (expr: Expr): void => {
    const token = expr.k === "path" ? reads(expr) : null;
    if (token) referenced.add(nativeUrl(token));
  };
  for (const view of code.views) {
    for (const statement of [...view.body, ...[...view.helpers.values()].flat()])
      walk(statement, visit);
  }
  return all
    .filter((token) => token.kind === "color" || referenced.has(nativeUrl(token)))
    .slice(0, MAX_NATIVE_TOKENS);
}

async function webSide(
  root: string,
  webJson: Record<string, unknown> | null
): Promise<{ tokens: WebToken[]; files: string[] }> {
  const listed = await findWorkspaceFiles({
    workspaceRoot: root,
    limit: MAX_WEB_FILES,
    filePattern: /\.(?:[cm]?[jt]sx?|css)$/i
  });
  const modules = listed.filter(
    (file) => !isTestFilePath(file) && /\.(?:[cm]?[jt]sx?)$/i.test(file) && !/\.d\.ts$/.test(file)
  );
  const fromModules = await readModuleTokens(root, modules);
  const tokenFiles = [
    ...new Set([
      ...fromModules.map((token) => token.file),
      ...listed.filter((file) => file.endsWith(".css"))
    ])
  ];
  return {
    tokens: [...webTokensFromJson(webJson), ...fromModules],
    files: [...tokenFiles, ...listed.filter(isTestFilePath)]
  };
}

function propsOf(view: View, enums: ReadonlyMap<string, string[]>): ComponentProp[] {
  return view.props.map((prop) => {
    const cases = prop.type ? enums.get(prop.type) : undefined;
    const fallback = prop.fallback ? exprText(prop.fallback) : undefined;
    return {
      name: prop.name,
      ...(prop.type ? { type: prop.type } : {}),
      required: prop.required,
      ...(cases && cases.length > 0 ? { values: cases } : {}),
      ...(fallback ? { default: fallback } : {})
    };
  });
}

const ownName = (token: NativeToken): string => `--${kebab(token.owner)}-${kebab(token.name)}`;

const tokenUse = (
  plan: ReadonlyMap<string, TokenPlan["tokens"][number]>,
  token: NativeToken
): ComponentTokenUse => {
  const planned = plan.get(nativeUrl(token));
  return {
    name: planned?.cssName ?? ownName(token),
    value: token.value,
    ...(token.dark ? { dark: token.dark } : {}),
    declared: nativeUrl(token)
  };
};

interface Prepared {
  code: SwiftCodebase;
  index: TokenIndex;
  tokens: NativeToken[];
  plan: TokenPlan;
  /** The planned token by `owner.name`. */
  planned: ReadonlyMap<string, TokenPlan["tokens"][number]>;
}

/** Reads the tokens of the Swift side and decides which of them the web client shares. */
async function prepare(input: NativeComponentsInput, code: SwiftCodebase): Promise<Prepared> {
  const index = createTokenIndex(code.members);
  const tokens = designTokens(code, index.tokens, (expr) => index.reference(expr, ""));
  const web = await webSide(input.root, input.webTokens ?? null);
  const nativeFiles = [...new Set(tokens.map((token) => token.file))];
  const webFiles = [
    ...new Set(web.tokens.map((token) => token.file).filter((file) => file !== "stylesheet")),
    ...web.files.filter((file) => file.endsWith(".css"))
  ];
  const tests = await findParityTests(input.root, web.files, nativeFiles, webFiles);
  const plan = planTokens(tokens, web.tokens, tests);
  return {
    code,
    index,
    tokens,
    plan,
    planned: new Map(plan.tokens.map((entry) => [nativeUrl(entry.token), entry]))
  };
}

interface Job {
  view: View;
  id: string;
}

/** The views to write, each with its id: the catalog's own on a resync, else a free one. */
function jobsOf(input: NativeComponentsInput, code: SwiftCodebase): Job[] {
  const entries = input.resync?.entries;
  const known = (view: View): ComponentEntry | undefined =>
    entries?.find(
      (entry) =>
        entry.platform === PLATFORM && entry.source === view.file && entry.title === view.name
    );
  const taken = new Set(input.takenIds ?? []);
  const ids = new SlugRegistry();
  for (const id of taken) ids.take(id, "component");
  const idOf = (view: View): string => {
    const base = kebab(view.name) || "component";
    return known(view)?.id ?? ids.take(taken.has(base) ? `${base}-${PLATFORM}` : base, "component");
  };
  return libraryViews(code)
    .filter((view) => !entries || known(view))
    .slice(0, MAX_NATIVE_COMPONENTS)
    .map((view) => ({ view, id: idOf(view) }))
    .filter(({ id }) => !input.resync || input.resync.rebuild.has(id));
}

interface Shared {
  prepared: Prepared;
  usage: ViewContext["usage"];
  views: ReadonlyMap<string, View>;
  enums: ReadonlyMap<string, string[]>;
  hashes: Map<string, string | null>;
  pictures: FoundPictures;
  root: string;
}

/** The files and catalog entry of one view's recreation; null when its body writes nothing. */
function recreation(
  job: Job,
  shared: Shared
): { entry: ComponentEntry; files: Map<string, Uint8Array>; picture: boolean } | null {
  const { view, id } = job;
  const { prepared, pictures } = shared;
  const ctx: ViewContext = {
    index: prepared.index,
    views: shared.views,
    cssName: (token) => prepared.planned.get(nativeUrl(token))?.cssName ?? ownName(token),
    used: new Map(),
    usage: shared.usage,
    notes: new Set(),
    inlined: new Set()
  };
  const sample = prepared.code.samples.get(view.name) ?? [];
  const html = recreateView(view, sample, ctx);
  if (!html.trim()) return null;
  const picture = pictures.found.get(view.name);
  const used = [...ctx.used.values()];
  const built = [
    view.file,
    ...used.map((token) => token.file),
    ...[...ctx.inlined].flatMap((name) => shared.views.get(name)?.file ?? [])
  ];
  const entry: ComponentEntry = {
    id,
    title: view.name,
    section: SECTION,
    layout: "",
    ...(picture ? { picture: `${DIR}/${id}.png` } : {}),
    html: `${DIR}/${id}.html`,
    contains: { text: 0, shapes: 0, pictures: 0, icons: [], tables: 0, charts: 0, groups: 0 },
    notes: [
      RECREATION_NOTE,
      ...ctx.notes,
      picture ? `reference picture: ${picture.from}` : `no reference picture taken: ${pictures.why}`
    ],
    source: view.file,
    props: propsOf(view, shared.enums),
    inputs: readInputs(shared.root, [...new Set(built)], shared.hashes),
    readme: `${DIR}/${id}.md`,
    platform: PLATFORM,
    tokens: used.map((token) => tokenUse(prepared.planned, token))
  };
  const files = new Map<string, Uint8Array>([
    [entry.html, encoder.encode(`${formatHtml(stampRoots(html, id))}\n`)],
    [
      entry.readme!,
      encoder.encode(nativeReadme(entry, sample, picture?.from ?? null, [...ctx.notes]))
    ]
  ]);
  if (picture) files.set(entry.picture!, picture.bytes);
  return { entry, files, picture: picture !== undefined };
}

/**
 * The SwiftUI views of the codebase under `input.root` as design-system files;
 * null when it has no view and no token. A view without a reference picture is
 * still written, and the result says no picture was taken.
 */
export async function nativeComponentFiles(
  input: NativeComponentsInput
): Promise<NativeComponents | null> {
  if (input.resync && !input.resync.entries.some((entry) => entry.platform === PLATFORM))
    return null;
  const code = await readSwiftCodebase(input.root);
  if (!code) return null;
  const prepared = await prepare(input, code);
  const jobs = jobsOf(input, code);
  const shared: Shared = {
    prepared,
    usage: new Map(),
    views: new Map(code.views.map((view) => [view.name, view])),
    enums: new Map([...code.enums].map(([owner, cases]) => [owner.split(".").pop()!, cases])),
    hashes: new Map(),
    root: input.root,
    pictures: await referencePictures(new Map(jobs.map(({ view }) => [view.name, view.file])), {
      root: input.root,
      files: jobs.length > 0 ? [...code.files, ...(await listPictures(input.root))] : [],
      ...(input.picturesDir ? { suppliedDir: input.picturesDir } : {}),
      ...(input.render ? { render: input.render } : {})
    })
  };
  const out: NativeComponents = {
    files: new Map(),
    index: [],
    warnings: [],
    pictures: 0,
    tokens: null,
    plan: prepared.plan,
    readme: []
  };
  for (const job of jobs) {
    const made = recreation(job, shared);
    if (!made) continue;
    for (const [name, bytes] of made.files) out.files.set(name, bytes);
    out.pictures += made.picture ? 1 : 0;
    out.index.push(made.entry);
  }
  if (out.index.length === 0 && prepared.tokens.length === 0) return null;
  finish(out, prepared.plan, shared.usage, input, shared.pictures.why);
  return out;
}

async function listPictures(root: string): Promise<string[]> {
  return findWorkspaceFiles({ workspaceRoot: root, limit: MAX_WEB_FILES, filePattern: /\.png$/i });
}

function finish(
  out: NativeComponents,
  plan: TokenPlan,
  usage: ViewContext["usage"],
  input: NativeComponentsInput,
  why: string
): void {
  if (out.index.length > 0 && !input.resync) {
    out.files.set(COMPONENTS_FILE, encoder.encode(`${JSON.stringify(out.index, null, 2)}\n`));
  }
  if (plan.tokens.length > 0 && !input.resync) {
    out.tokens = tokensDocument(plan.tokens, usage, input.webTokens ?? null);
    out.files.set("tokens.json", encoder.encode(`${JSON.stringify(out.tokens.json, null, 2)}\n`));
    out.files.set("tokens.css", encoder.encode(out.tokens.css));
  }
  const without = out.index.length - out.pictures;
  if (without > 0) {
    out.warnings.push(
      designWarning("native_components_no_picture", {
        count: without,
        total: out.index.length,
        detail: why
      })
    );
  }
  out.readme = readmeLines(out, plan);
}

function readmeLines(out: NativeComponents, plan: TokenPlan): string[] {
  const lines: string[] = [];
  if (out.index.length > 0) {
    lines.push(
      `${out.index.length} SwiftUI views are listed in \`${COMPONENTS_FILE}\` under "${SECTION}" (\`platform: "${PLATFORM}"\`). Each snippet is a web recreation written from the Swift source — a maintained copy, not the real component: its CSS reads the token custom properties with the code's value as fallback, and its \`components/<id>.md\` names the Swift file it mirrors, the token values it uses and what it does not reproduce. ${out.pictures} come with a reference picture of the real component (\`components/<id>.png\`); ${out.index.length - out.pictures} do not, and their recreation is still usable.`
    );
  }
  for (const client of plan.clients) {
    const evidence =
      client.tests.length > 0
        ? `a test reads it together with a web token file (${client.tests
            .slice(0, 2)
            .map((test) => `\`${test}\``)
            .join(", ")})`
        : `${client.agreeing} of ${client.agreeing + client.differing} same-named web tokens have identical values`;
    lines.push(
      client.shared
        ? `Tokens in \`${client.file}\` are shared with the web client (${evidence}): one token set in \`tokens.json\` / \`tokens.css\`, shared tokens under the web client's names${client.differing > 0 ? `, ${client.differing} with a different value flagged in their usage note` : ""}.`
        : `Tokens in \`${client.file}\` are native only: no web token file shares their values.`
    );
  }
  return lines;
}
