/**
 * The documents under a search root: which extensions count, the capped walk
 * and its short-lived cache.
 */

import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { settleExecFailure } from "../../platform/learned-exec.js";
import { resolveTool, toolExecEnv } from "../../utils/bundled-tools.js";
import { startLearnedDeadline } from "../../utils/learned-deadline.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { EMAIL_EXTENSIONS } from "../document/formats/email.js";
import { RG_DEADLINES, rgIgnorePatterns, type RgIgnoreProfile } from "../ripgrep.js";

const execFileAsync = promisify(execFile);

const SEARCHABLE_DOCUMENT_EXTENSIONS = [
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "xls",
  "ods",
  "odt",
  "odp",
  "rtf",
  "epub",
  "doc",
  "ppt",
  ...EMAIL_EXTENSIONS
];
export const SEARCHABLE_DOCUMENT_GLOB = `*.{${SEARCHABLE_DOCUMENT_EXTENSIONS.join(",")}}`;
const MAX_DOCUMENT_FILES = 400; // @provenance cap

/** What of the tree a listing covers. */
export interface DocumentListingScope {
  include?: string[];
  exclude?: string[];
  ignoreProfile?: RgIgnoreProfile;
}

/**
 * A listing is reused this long; writes through the tool executor drop it at once.
 * @provenance design
 */
const LISTING_TTL_MS = 3_000;
/**
 * Directory listings kept in the listing cache.
 * @provenance cap
 */
const MAX_CACHED_LISTINGS = 16;
const listingCache = new Map<string, { at: number; listing: DocumentListing }>();
let listingGeneration = 0;

/** Forget cached document listings — call after anything that may add or remove files. */
export function invalidateDocumentFileListings(): void {
  listingGeneration++;
  listingCache.clear();
}

function listingCacheKey(root: string, options: DocumentListingScope): string {
  return JSON.stringify([
    root,
    options.ignoreProfile,
    options.include ?? [],
    options.exclude ?? []
  ]);
}

export interface DocumentListing {
  files: string[];
  /** Documents found, `files` being the first `MAX_DOCUMENT_FILES` of them by path. */
  total: number;
  /** Why the walk stopped early; `total` is then a lower bound. */
  incomplete?: string;
}

/** Documents under `root` (a directory or one file), ignore profile applied. */
export async function listDocumentFiles(
  root: string,
  options: DocumentListingScope
): Promise<DocumentListing> {
  if (SEARCHABLE_DOCUMENT_EXTENSIONS.includes(path.extname(root).slice(1).toLowerCase()))
    return { files: [root], total: 1 };
  const key = listingCacheKey(root, options);
  const cached = listingCache.get(key);
  if (cached && Date.now() - cached.at < LISTING_TTL_MS) return cached.listing;
  const generation = listingGeneration;
  const listing = await walkDocumentFiles(root, options);
  // A walk that stopped early is not remembered; neither is one a write overtook.
  if (!listing.incomplete && generation === listingGeneration) {
    if (listingCache.size >= MAX_CACHED_LISTINGS) listingCache.clear();
    listingCache.set(key, { at: Date.now(), listing });
  }
  return listing;
}

/** The listed documents in path order, so a capped search reads the same ones each time. */
function toListing(root: string, stdout: string, incomplete?: string): DocumentListing {
  const all = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
  return {
    files: all.slice(0, MAX_DOCUMENT_FILES).map((rel) => path.join(root, rel)),
    total: all.length,
    ...(incomplete ? { incomplete } : {})
  };
}

async function walkDocumentFiles(
  root: string,
  options: DocumentListingScope
): Promise<DocumentListing> {
  // A plain file (a search scoped to `src/app.ts`) holds no documents to list;
  // spawning rg with it as cwd fails ENOTDIR.
  const isDirectory = await stat(root).then(
    (info) => info.isDirectory(),
    () => false
  );
  if (!isDirectory) return { files: [], total: 0 };
  // --iglob: `SCAN.PDF` and `Report.DOCX` are documents like their lowercase twins.
  const args = ["--files", "--color", "never", "--iglob", SEARCHABLE_DOCUMENT_GLOB];
  for (const pattern of rgIgnorePatterns(options.ignoreProfile)) args.push("-g", `!${pattern}`);
  for (const pattern of options.exclude ?? [])
    if (pattern.trim()) args.push("-g", `!${pattern.trim()}`);
  for (const pattern of options.include ?? []) if (pattern.trim()) args.push("-g", pattern.trim());
  const run = startLearnedDeadline(RG_DEADLINES.files);
  try {
    const { stdout } = await execFileAsync(resolveTool("rg"), args, {
      cwd: root,
      timeout: run.deadline.ms,
      maxBuffer: 2 * 1024 * 1024,
      env: toolExecEnv()
    });
    run.settle("ok");
    return toListing(root, stdout);
  } catch (error) {
    settleExecFailure(run, error);
    const err = error as { code?: number | string; stdout?: string };
    // rg exit 1 = no document found: a real, cacheable answer.
    if (err.code === 1) return { files: [], total: 0 };
    console.warn(`[workspace_search] document listing failed: ${unknownErrorMessage(error)}`);
    // Whole lines of what was listed before the cut.
    const partial = err.stdout ?? "";
    return toListing(
      root,
      partial.slice(0, partial.lastIndexOf("\n") + 1),
      "listing the documents stopped early"
    );
  }
}
