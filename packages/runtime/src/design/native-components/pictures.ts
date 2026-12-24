import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { findWorkspaceFiles } from "../../tools/workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

/**
 * Reference pictures of the real native components, stored beside their web
 * recreations. Fail open: a component without one still has its recreation,
 * and the import says no picture was taken and why.
 *
 * Where a picture can come from, in order:
 * 1. an explicit renderer (`PreviewRenderer`) the caller supplies — the step
 *    that would build the user's own project and render the view's `#Preview`
 *    (an Xcode build, a simulator or a host test target). Nothing in Mokun
 *    runs one by default.
 * 2. pictures that already exist: a folder the user names (`suppliedDir`), or
 *    the snapshot-test images in the repo (`__Snapshots__`, `ReferenceImages`),
 *    matched to a view by file name.
 */

export interface PreviewRequest {
  /** Absolute path of the codebase. */
  root: string;
  /** The view's type name. */
  view: string;
  /** The Swift file that declares it, relative to `root`. */
  file: string;
}

/** Renders the real view to a PNG, or null when it cannot (no Xcode, a build failure, a sandbox). */
export type PreviewRenderer = (request: PreviewRequest) => Promise<Uint8Array | null>;

export interface ReferencePicture {
  bytes: Uint8Array;
  /** Where it came from, for the component's notes. */
  from: string;
}

/**
 * A reference picture larger than this is not stored with a snippet.
 * @provenance cap
 */
const MAX_PICTURE_BYTES = 4 * 1024 * 1024;
/**
 * Pictures listed in a supplied folder.
 * @provenance cap
 */
const MAX_LISTED_PICTURES = 2_000;

/** Folders snapshot-test libraries write their reference images to. */
const SNAPSHOT_DIR = /(?:^|\/)(?:__Snapshots__|ReferenceImages)\//i;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

const flat = (text: string): string => text.replace(/[^A-Za-z0-9]/g, "").toLowerCase();

/** The names a picture's file may carry for `view`: the name alone, without a leading `test`, without trailing counters. */
function namesOf(file: string): string[] {
  const stem = flat(path.posix.basename(file).replace(/\.png$/i, ""));
  const bare = stem.replace(/^test/, "");
  return [stem, bare, trimTrailing(stem, "0123456789"), trimTrailing(bare, "0123456789")];
}

async function readPng(abs: string): Promise<Uint8Array | null> {
  try {
    if ((await stat(abs)).size > MAX_PICTURE_BYTES) return null;
    const bytes = new Uint8Array(await readFile(abs));
    return PNG_SIGNATURE.every((byte, at) => bytes[at] === byte) ? bytes : null;
  } catch (error) {
    noteSuppressedError("design-native-components.pictures.read", error, "probe");
    return null;
  }
}

export interface PictureSources {
  root: string;
  /** Every file of the codebase, relative paths. */
  files: readonly string[];
  /** An absolute folder of pictures the user supplied. */
  suppliedDir?: string;
  render?: PreviewRenderer;
}

export interface FoundPictures {
  found: Map<string, ReferencePicture>;
  /** Why a view has no picture, when none was found for it. */
  why: string;
}

/** What it takes to get a picture when none was taken: shown to the user in the import's note. */
export const NO_PICTURE_REASON =
  "no preview renderer ran and no matching image was found (name a folder of PNGs after the views, or keep snapshot-test images in the repo)";

/** The reference pictures found or rendered for the views in `views` (name → declaring file). */
export async function referencePictures(
  views: ReadonlyMap<string, string>,
  sources: PictureSources
): Promise<FoundPictures> {
  const found = new Map<string, ReferencePicture>();
  const pools: Array<{ dir: string; files: string[]; from: string }> = [
    {
      dir: sources.root,
      files: sources.files.filter((file) => SNAPSHOT_DIR.test(file) && /\.png$/i.test(file)),
      from: "a snapshot-test image in the repo"
    }
  ];
  if (sources.suppliedDir) {
    const listed = await findWorkspaceFiles({
      workspaceRoot: sources.suppliedDir,
      limit: MAX_LISTED_PICTURES,
      filePattern: /\.png$/i
    });
    pools.unshift({ dir: sources.suppliedDir, files: listed, from: "a picture the user supplied" });
  }
  for (const [view, file] of views) {
    const wanted = flat(view);
    for (const pool of pools) {
      const hit = pool.files.find((candidate) => namesOf(candidate).includes(wanted));
      const bytes = hit ? await readPng(path.join(pool.dir, hit)) : null;
      if (bytes) {
        found.set(view, { bytes, from: pool.from });
        break;
      }
    }
    if (found.has(view) || !sources.render) continue;
    try {
      const bytes = await sources.render({ root: sources.root, view, file });
      if (bytes) found.set(view, { bytes, from: "rendered from the view's #Preview" });
    } catch (error) {
      noteSuppressedError("design-native-components.pictures.render", error, "best-effort");
    }
  }
  return { found, why: NO_PICTURE_REASON };
}
