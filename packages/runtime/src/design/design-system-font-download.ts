/**
 * One family from Google Fonts: its css2 stylesheet and the files it names,
 * rewritten to the project's `fonts/` folder.
 */

import { createHash } from "node:crypto";

import type { CachedFamily } from "./design-system-font-cache.js";

const CSS_ORIGIN = "https://fonts.googleapis.com/css2";
const FILE_ORIGIN = "https://fonts.gstatic.com/";
/** css2 answers woff2 only to a browser that reads it. */
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
/** Axis requests, widest first: a variable range, the usual static weights, then the default. */
const AXIS_REQUESTS = [":wght@100..900", ":wght@400;500;600;700", ":wght@400;700", ""] as const;
/**
 * Dump-size cap (bytes), not a budget: the files of one family.
 * @provenance cap
 */
const MAX_FAMILY_BYTES = 2 * 1024 * 1024;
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

export const fetchWithTimeout: FontFetch = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });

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
export type FamilyOutcome =
  { kind: "served"; family: CachedFamily } | { kind: "unserved" } | { kind: "unusable" };

class UnusableFamilyError extends Error {}

/** Families whose answer was unusable; asked again after a restart, not on every page. */
export const unusableThisRun = new Set<string>();

export async function fetchFamily(family: string, fetchFn: FontFetch): Promise<FamilyOutcome> {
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
