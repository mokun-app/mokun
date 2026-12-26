import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { mokunConfigDir } from "../utils/config-dir.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { readCacheQuiet, writeCache, type CachedFamily } from "./design-system-font-cache.js";
import { bundledFontFamily, type BundledFamily } from "./design-system-bundled-fonts.js";
import {
  hasLocalFontFace,
  localFontFaces,
  metricSubstitute,
  stackFamilies
} from "./design-system-font-stacks.js";
import { designThemeFromCss } from "./design-system-theme.js";

/**
 * Font files for a design system that names its families but ships none
 * (every pack system: `DESIGN.md` + `tokens.css`). The families of each font
 * stack (`--font-display`, `--font-body`, `--font-mono`; the first of every
 * stack before the second of any, at most `MAX_FAMILIES`) that have no
 * `@font-face` file yet are fetched once from Google Fonts — openly licensed
 * (OFL / Apache / UFL), so a copy in the project is allowed — cached app-wide
 * under `<configDir>/design-fonts/`, written into the project's
 * `design-system/fonts/` and declared at the top of its `tokens.css`; a family
 * Google cannot deliver (offline, or not served) comes from the design pack's
 * bundled fonts when it ships it (`design-system-bundled-fonts.ts`). From
 * there the page-asset copy (`design-system-page-assets.ts`) puts it next to
 * every page, so the preview and every export render it offline. A family
 * Google does not serve (a system font such as Avenir, a proprietary one such
 * as Calibri, whose metric-compatible counterpart Carlito
 * `design-system-font-stacks.ts` lists after it) is never copied: it is
 * referenced as an installed font (`@font-face` with `src: local()`), so a
 * machine that has it shows it and a stack falls on to the next family
 * otherwise.
 *
 * Fail open: no network, a refused family or a slow server leaves the page on
 * its fallback fonts; callers wait at most `DESIGN_FONT_WAIT_MS` and a later
 * completion serves the next page.
 */

/**
 * Longest a page write waits for a fetch. Measured cold from this Mac:
 * Inter (one css2 request + seven subset files, 219 kB, the
 * files fetched in parallel) took 190 ms; three families Google does not
 * serve (Didot, Avenir Next, SF Mono: four refused css2 requests each) took
 * 620 ms; the same seven files fetched one after another ~1.0 s. 3 s covers a
 * slow link several times over; past it the page proceeds on its fallback
 * fonts and the next page gets the files.
 * @provenance measured
 */
export const DESIGN_FONT_WAIT_MS = 3_000;

const CSS_ORIGIN = "https://fonts.googleapis.com/css2";
const FILE_ORIGIN = "https://fonts.gstatic.com/";
/** css2 answers woff2 only to a browser that reads it. */
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
/** Axis requests, widest first: a variable range, the usual static weights, then the default. */
const AXIS_REQUESTS = [":wght@100..900", ":wght@400;500;600;700", ":wght@400;700", ""] as const;
/**
 * Dump-size caps (bytes), not budgets: one family, and every file of one system.
 * @provenance cap
 */
const MAX_FAMILY_BYTES = 2 * 1024 * 1024;
// @provenance cap
const MAX_SYSTEM_BYTES = 6 * 1024 * 1024;
const MAX_FAMILIES = 6; // @provenance cap
/**
 * Safety cap on one font request: the download outlives DESIGN_FONT_WAIT_MS, so a slow link costs the next page, not this one.
 * @provenance cap
 */
const FETCH_TIMEOUT_MS = 15_000;

export type FontFetch = (
  url: string,
  init: { headers: Record<string, string> }
) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface DesignFontsOptions {
  fetch?: FontFetch;
  cacheDir?: string;
  /** The design pack to take bundled fonts from; undefined resolves the staged pack, null has none. */
  packDir?: string | null;
}

export interface DesignFontsResult {
  /** Families now declared with local files. */
  added: string[];
  /** Families no source serves (system fonts stay as they are). */
  unavailable: string[];
  /** Set when the network failed; nothing was written for those families. */
  error?: string;
}

/** The stacks of a tokens stylesheet as families: its three font roles, each in stack order. */
function themeStacks(tokensCss: string): { stacks: string[][]; declared: Set<string> } | null {
  const theme = designThemeFromCss(tokensCss);
  if (!theme) return null;
  const declared = new Set((theme.fontFaces ?? []).map((face) => face.family.toLowerCase()));
  const stacks = [theme.fonts.display, theme.fonts.body, theme.fonts.mono].map((stack) =>
    stack ? stackFamilies(stack) : []
  );
  return { stacks, declared };
}

/** The families of the stacks, first of every stack before second of any, each once. */
function inStackOrder(stacks: readonly string[][]): string[] {
  const families: string[] = [];
  const longest = Math.max(0, ...stacks.map((stack) => stack.length));
  for (let position = 0; position < longest; position += 1) {
    for (const stack of stacks) {
      const family = stack[position];
      if (family && !families.some((known) => known.toLowerCase() === family.toLowerCase())) {
        families.push(family);
      }
    }
  }
  return families;
}

/**
 * What the stacks of a tokens stylesheet still need: `fetch`, the families Google could serve that
 * declare no font file; `substituted`, proprietary families an open counterpart stands in for (the
 * counterpart is fetched where the stack lists it, the proprietary one is referenced as installed).
 */
function stackNeeds(tokensCss: string): { fetch: string[]; substituted: string[] } {
  const read = themeStacks(tokensCss);
  const open = (family: string): boolean => !read?.declared.has(family.toLowerCase());
  const families = read ? inStackOrder(read.stacks).filter(open) : [];
  return {
    fetch: families.filter((family) => !metricSubstitute(family)).slice(0, MAX_FAMILIES),
    substituted: families.filter((family) => metricSubstitute(family))
  };
}

/** The families a tokens stylesheet names but declares no font file for, that Google could serve. */
export const missingFontFamilies = (tokensCss: string): string[] => stackNeeds(tokensCss).fetch;

/**
 * Every family a tokens stylesheet names without a font file of its own — what
 * `stylesheetFontFaces` resolves, so a picture drawn from the stylesheet can
 * key on it.
 */
export const neededFontFamilies = (tokensCss: string): string[] => {
  const needs = stackNeeds(tokensCss);
  return [...needs.fetch, ...needs.substituted];
};

/** The file-name stem of a family (`Open Sans` → `open-sans`). */
export const fontFileSlug = (family: string): string =>
  family
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || createHash("sha256").update(family).digest("hex").slice(0, 8);

/** css2 stylesheet of one family, or null when Google does not serve it. */
async function familyCss(family: string, fetchFn: FontFetch): Promise<string | null> {
  const name = encodeURIComponent(family).replace(/%20/g, "+");
  for (const axes of AXIS_REQUESTS) {
    const response = await fetchFn(`${CSS_ORIGIN}?family=${name}${axes}&display=swap`, {
      headers: { "user-agent": USER_AGENT }
    });
    if (response.ok) return response.text();
    // 400 = this axis set is not offered (or no such family): try the next one.
    if (response.status !== 400)
      throw new Error(`fonts.googleapis.com answered ${response.status}`);
  }
  return null;
}

/**
 * What Google answered for a family: files to keep, a definitive "no such
 * family" (remembered on disk), or an answer this importer cannot use today
 * (foreign file hosts, too large) — remembered for this process only.
 */
type FamilyOutcome =
  { kind: "served"; family: CachedFamily } | { kind: "unserved" } | { kind: "unusable" };

class UnusableFamilyError extends Error {}

/** Families whose answer was unusable; asked again after a restart, not on every page. */
const unusableThisRun = new Set<string>();

async function fetchFamily(family: string, fetchFn: FontFetch): Promise<FamilyOutcome> {
  const css = await familyCss(family, fetchFn);
  if (css === null) return { kind: "unserved" };
  const urls = [...new Set([...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!.trim()))];
  if (urls.length === 0 || urls.some((url) => !url.startsWith(FILE_ORIGIN))) {
    return { kind: "unusable" };
  }
  try {
    return { kind: "served", family: await downloadFamily(family, css, urls, fetchFn) };
  } catch (error) {
    if (error instanceof UnusableFamilyError) return { kind: "unusable" };
    throw error;
  }
}

async function downloadFamily(
  family: string,
  css: string,
  urls: string[],
  fetchFn: FontFetch
): Promise<CachedFamily> {
  const base = fontFileSlug(family);
  const files = await Promise.all(
    urls.map(async (url, index) => {
      const response = await fetchFn(url, { headers: { "user-agent": USER_AGENT } });
      if (!response.ok) throw new Error(`fonts.gstatic.com answered ${response.status}`);
      const declared = Number(response.headers?.get("content-length"));
      if (declared > MAX_FAMILY_BYTES) throw new UnusableFamilyError(family);
      const ext = /\.(woff2?|ttf|otf)(?:$|\?)/.exec(url)?.[1] ?? "woff2";
      return {
        url,
        name: `${base}-${index + 1}.${ext}`,
        bytes: Buffer.from(await response.arrayBuffer())
      };
    })
  );
  if (files.reduce((sum, file) => sum + file.bytes.length, 0) > MAX_FAMILY_BYTES) {
    throw new UnusableFamilyError(family);
  }
  let local = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const file of files) local = local.split(file.url).join(`"fonts/${file.name}"`);
  return {
    css: local.replace(/\n\s*\n/g, "\n").trim(),
    files: files.map(({ name, bytes }) => ({ name, bytes }))
  };
}

const inFlight = new Map<string, Promise<DesignFontsResult>>();

/**
 * Give the project's design system the font files its stacks name. Idempotent
 * (a family with an `@font-face` is never fetched again) and deduped per
 * project while running. Never throws.
 */
export function ensureDesignSystemFonts(
  projectRoot: string,
  options: DesignFontsOptions = {}
): Promise<DesignFontsResult> {
  const key = path.resolve(projectRoot);
  const running = inFlight.get(key);
  if (running) return running;
  const work = runEnsure(key, options)
    .catch((error: unknown): DesignFontsResult => {
      noteSuppressedError("design-fonts.ensure", error, "best-effort");
      return { added: [], unavailable: [], error: unknownErrorMessage(error) };
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, work);
  return work;
}

interface Collected {
  result: DesignFontsResult;
  /** Downloaded (or cached) families; `result.added` names these. */
  found: CachedFamily[];
  /** Families the design pack ships. */
  bundled: BundledFamily[];
}

/**
 * Each family from the app-wide cache, else Google, else the design pack; a
 * family nobody serves is remembered too. The pack comes last: some of its
 * files are script subsets (CJK), so a full copy wins whenever one can be had,
 * and the pack keeps the family working offline.
 */
async function collectFamilies(
  families: readonly string[],
  options: DesignFontsOptions
): Promise<Collected> {
  const packDir = options.packDir === undefined ? resolveDesignPackDir() : options.packDir;
  const { result, found } = await collectRemote(families, options);
  const bundled: BundledFamily[] = [];
  for (const family of families) {
    if (result.added.includes(family)) continue;
    const own = bundledFontFamily(family, packDir);
    if (!own) continue;
    bundled.push(own);
    result.unavailable = result.unavailable.filter((name) => name !== family);
  }
  if (bundled.length > 0 && bundled.length + result.added.length === families.length) {
    delete result.error;
  }
  return { result, found, bundled };
}

async function collectRemote(
  families: readonly string[],
  options: DesignFontsOptions
): Promise<Omit<Collected, "bundled">> {
  const cacheRoot = options.cacheDir ?? path.join(mokunConfigDir(), "design-fonts");
  const fetchFn =
    options.fetch ??
    ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }));
  const result: DesignFontsResult = { added: [], unavailable: [] };
  const found: CachedFamily[] = [];
  for (const family of families) {
    const cacheDir = path.join(cacheRoot, fontFileSlug(family));
    let entry = readCacheQuiet(cacheDir);
    if (!entry) {
      if (unusableThisRun.has(family)) {
        result.unavailable.push(family);
        continue;
      }
      let outcome: FamilyOutcome;
      try {
        outcome = await fetchFamily(family, fetchFn);
      } catch (error) {
        result.error = unknownErrorMessage(error);
        continue;
      }
      if (outcome.kind === "unusable") {
        unusableThisRun.add(family);
        result.unavailable.push(family);
        continue;
      }
      entry = outcome.kind === "served" ? outcome.family : { css: "", files: [] };
      writeCache(cacheDir, entry);
    }
    if (entry.files.length > 0) {
      found.push(entry);
      result.added.push(family);
    } else {
      result.unavailable.push(family);
    }
  }
  return { result, found };
}

/** The stylesheet text declaring what was collected: files (`url("fonts/<name>")`) and installed-by-name families. */
function fontDeclarations(input: {
  bundled: readonly BundledFamily[];
  fetched: readonly CachedFamily[];
  fetchedFamilies: readonly string[];
  installed: readonly string[];
}): string[] {
  const { bundled, fetched, fetchedFamilies, installed } = input;
  return [
    ...(bundled.length > 0
      ? [
          `/* Font files for ${bundled.map((entry) => entry.family).join(", ")} (bundled, open licenses), added by Mokun. */`,
          ...bundled.map((entry) => entry.css)
        ]
      : []),
    ...(fetched.length > 0
      ? [
          `/* Font files for ${fetchedFamilies.join(", ")} (Google Fonts, open licenses), added by Mokun. */`,
          ...fetched.map((entry) => entry.css)
        ]
      : []),
    ...(installed.length > 0
      ? [
          `/* Installed fonts by name, no files: ${installed.join(", ")}. */`,
          ...installed.map(localFontFaces)
        ]
      : [])
  ];
}

/** Installed by name only: what no source serves, and the proprietary families a counterpart stands in for. */
function installedByName(
  result: DesignFontsResult,
  substituted: readonly string[],
  tokensCss: string
): string[] {
  return [...new Set([...result.unavailable, ...substituted])].filter(
    (family) => !hasLocalFontFace(tokensCss, family)
  );
}

/** Families collected from the network and the pack, held back past the size cap of one system. */
function withinSystemCap(found: readonly CachedFamily[]): CachedFamily[] {
  const bytes = found.flatMap((entry) => entry.files).reduce((sum, f) => sum + f.bytes.length, 0);
  return bytes > MAX_SYSTEM_BYTES ? [] : [...found];
}

async function runEnsure(
  projectRoot: string,
  options: DesignFontsOptions
): Promise<DesignFontsResult> {
  const filesDir = path.join(projectRoot, PROJECT_DESIGN_SYSTEM_DIR);
  const tokensFile = path.join(filesDir, "tokens.css");
  if (!existsSync(tokensFile)) return { added: [], unavailable: [] };
  let tokens: string;
  try {
    tokens = readFileSync(tokensFile, "utf8");
  } catch (error) {
    noteSuppressedError("design-fonts.read-tokens", error, "probe");
    return { added: [], unavailable: [] };
  }
  const { fetch: families, substituted } = stackNeeds(tokens);
  if (families.length === 0 && substituted.length === 0) return { added: [], unavailable: [] };
  const { result, found, bundled } = await collectFamilies(families, options);
  // The size cap guards the download; the pack's own files are known and do not count.
  const fetched = withinSystemCap(found);
  const files = [...bundled, ...fetched];
  const installed = installedByName(result, substituted, tokens);
  // The folder may have been removed while the files downloaded: never bring it back.
  if ((files.length === 0 && installed.length === 0) || !existsSync(filesDir)) {
    return { ...result, added: [] };
  }
  const added = [
    ...bundled.map((entry) => entry.family),
    ...(fetched.length > 0 ? result.added : [])
  ];
  writeFontFiles(filesDir, files);
  // Re-read: the system may have been replaced while the files downloaded.
  if (readFileSync(tokensFile, "utf8") !== tokens) return { ...result, added: [] };
  const parts = fontDeclarations({ bundled, fetched, fetchedFamilies: result.added, installed });
  writeFileAtomic(tokensFile, `${parts.join("\n")}\n${tokens}`);
  return { ...result, added };
}

function writeFontFiles(filesDir: string, found: readonly Pick<CachedFamily, "files">[]): void {
  if (found.length === 0) return;
  const fontsDir = path.join(filesDir, "fonts");
  if (!existsSync(fontsDir)) mkdirSync(fontsDir);
  for (const file of found.flatMap((entry) => entry.files)) {
    writeFileSync(path.join(fontsDir, file.name), file.bytes);
  }
}

export interface StylesheetFonts {
  /** `@font-face` rules for the families the stylesheet names without a file; files inline as `data:` URLs. */
  css: string;
  /** False when a source failed (no network): a later try may deliver more. */
  complete: boolean;
}

const DATA_URL_TYPES: Readonly<Record<string, string>> = {
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf"
};

/** `url("fonts/<name>")` of every collected file as a `data:` URL: the rules then need no folder beside them. */
function inlineFontFiles(css: string, files: ReadonlyArray<CachedFamily["files"][number]>): string {
  let inline = css;
  for (const file of files) {
    const type = DATA_URL_TYPES[path.extname(file.name).slice(1).toLowerCase()] ?? "font/woff2";
    inline = inline
      .split(`"fonts/${file.name}"`)
      .join(`"data:${type};base64,${file.bytes.toString("base64")}"`);
  }
  return inline;
}

/**
 * The font rules a page that carries only a tokens stylesheet needs to draw
 * with its design system's fonts (a catalog specimen: no project, no
 * `design-system/fonts/`), from the same sources and rules as
 * `ensureDesignSystemFonts`. Fail open: a family nobody serves is referenced
 * as an installed font and the stack falls on to the next one. Never throws.
 */
export async function stylesheetFontFaces(
  tokensCss: string,
  options: DesignFontsOptions = {}
): Promise<StylesheetFonts> {
  const { fetch: families, substituted } = stackNeeds(tokensCss);
  if (families.length === 0 && substituted.length === 0) return { css: "", complete: true };
  try {
    const { result, found, bundled } = await collectFamilies(families, options);
    const fetched = withinSystemCap(found);
    const css = fontDeclarations({
      bundled,
      fetched,
      fetchedFamilies: result.added,
      installed: installedByName(result, substituted, tokensCss)
    }).join("\n");
    const files = [...bundled, ...fetched].flatMap((entry) => entry.files);
    return { css: inlineFontFiles(css, files), complete: result.error === undefined };
  } catch (error) {
    noteSuppressedError("design-fonts.stylesheet", error, "best-effort");
    return { css: "", complete: false };
  }
}
