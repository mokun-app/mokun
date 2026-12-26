import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync
} from "node:fs";
import path from "node:path";

import { CHAT_ARTIFACTS_DIR, CHATS_DIR } from "../workspace/chat-session-layout.js";
import { pageReferences } from "../tools/page-references.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import { localTokenFileRef } from "./design-system-tokens.js";

/**
 * The one copier of design-system files next to the pages that link them: a
 * page names `design-system/<file>` relative to itself, and each linked file
 * (and, for a stylesheet, what it loads in turn) is copied from the project's
 * `design-system/` folder next to the page — the one place the preview and
 * every export find it. Callers: the executor write plane after a page write,
 * the template seed, and the refresh after the project's system changed.
 */

/** Read at call time: `design-pack.ts` reaches this module through the design-system writer, so its constant is not bound yet while this one loads. */
const prefix = (): string => `${PROJECT_DESIGN_SYSTEM_DIR}/`;
/**
 * Dump-size cap per file (a font family or a logo, never a whole archive).
 * @provenance cap
 */
const MAX_FILE_BYTES = 25 * 1024 * 1024;
/**
 * Files one page pulls in, stylesheet references included.
 * @provenance cap
 */
const MAX_FILES = 200;
/**
 * Pages a refresh looks at per project.
 * @provenance cap
 */
const MAX_REFRESH_PAGES = 400;

export interface PageAssetSync {
  /** Copied this time, relative to the page (`design-system/fonts/x.woff2`). */
  copied: string[];
  /** Linked but not in the project's design system. */
  missing: string[];
}

/** `design-system/...` references of a page, relative to the page's folder. */
export function designSystemRefs(html: string): string[] {
  const refs = new Set<string>();
  for (const { ref: raw } of pageReferences(html)) {
    const ref = localTokenFileRef(raw);
    if (ref?.startsWith(prefix()) && ref.length > prefix().length) refs.add(ref);
  }
  return [...refs];
}

/** References a stylesheet makes, resolved against its own folder (`rel` = its path). */
function stylesheetRefs(css: string, rel: string): string[] {
  const dir = path.posix.dirname(rel);
  const refs: string[] = [];
  for (const { ref: raw } of pageReferences(css, { css: true })) {
    const ref = localTokenFileRef(raw);
    if (!ref) continue;
    const joined = path.posix.normalize(path.posix.join(dir, ref));
    if (joined.startsWith(prefix())) refs.push(joined);
  }
  return refs;
}

/** `rel` (`design-system/...`) inside the project's files folder, or null when it escapes or is absent. */
function sourceFile(filesDirReal: string, projectRoot: string, rel: string): string | null {
  const candidate = path.join(projectRoot, ...rel.split("/"));
  const stat = statSync(candidate, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > MAX_FILE_BYTES) return null;
  const real = realpathSync(candidate);
  const inside = path.relative(filesDirReal, real);
  return inside && !inside.startsWith("..") && !path.isAbsolute(inside) ? real : null;
}

function upToDate(source: string, target: string): boolean {
  const [from, to] = [statSync(source), statSync(target, { throwIfNoEntry: false })];
  return Boolean(to?.isFile() && to.size === from.size && to.mtimeMs >= from.mtimeMs);
}

/**
 * Copy the design-system files `html` links (and what linked stylesheets
 * load) from `projectRoot/design-system/` next to the page at `pageAbs`. Null
 * without a `design-system/` folder, or when the page lives inside that folder.
 * Idempotent: a file already there with the same size and a newer time is
 * left alone. Fail open: a refused or failed copy skips that file.
 */
export function copyDesignSystemNextToPage(
  projectRoot: string,
  pageAbs: string,
  html: string,
  /** Checkpoint capture before each copy; a throw skips that file. */
  beforeCopy?: (targetAbs: string) => void
): PageAssetSync | null {
  const filesDir = path.join(projectRoot, PROJECT_DESIGN_SYSTEM_DIR);
  if (!statSync(filesDir, { throwIfNoEntry: false })?.isDirectory()) return null;
  const pageDir = path.dirname(path.resolve(pageAbs));
  if (!statSync(pageDir, { throwIfNoEntry: false })?.isDirectory()) return null;
  const filesDirReal = realpathSync(filesDir);
  // A page of the design system itself already sits beside its files.
  if (path.resolve(pageDir, PROJECT_DESIGN_SYSTEM_DIR) === path.resolve(filesDir)) return null;
  if (!path.relative(filesDirReal, realpathSync(pageDir)).startsWith("..")) return null;

  const result: PageAssetSync = { copied: [], missing: [] };
  const queue = designSystemRefs(html);
  const seen = new Set<string>(queue);
  while (queue.length > 0 && seen.size <= MAX_FILES) {
    const rel = queue.shift()!;
    const source = sourceFile(filesDirReal, projectRoot, rel);
    if (!source) {
      result.missing.push(rel);
      continue;
    }
    const target = path.join(pageDir, ...rel.split("/"));
    try {
      if (!upToDate(source, target)) {
        beforeCopy?.(target);
        mkdirSync(path.dirname(target), { recursive: true });
        copyFileSync(source, target);
        result.copied.push(rel);
      }
      if (/\.css$/i.test(rel)) {
        for (const next of stylesheetRefs(readFileSync(source, "utf8"), rel)) {
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
    } catch (error) {
      noteSuppressedError("design-system-page-copy.copy", error, "best-effort");
    }
  }
  return result;
}

/**
 * When the design-system files next to a page last changed (ms; 0 without
 * any). What the page renders changes with them although its own file does
 * not, so a page's written-at stamp is the newer of the two.
 */
export function pageSystemCopiesWrittenAt(pageAbs: string): number {
  const dir = path.join(path.dirname(path.resolve(pageAbs)), PROJECT_DESIGN_SYSTEM_DIR);
  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return 0;
  let newest = 0;
  let seen = 0;
  const walk = (folder: string): void => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("design-system-page-copy.copies-written-at", error, "probe");
      return;
    }
    for (const entry of entries) {
      if (++seen > MAX_FILES) return;
      const abs = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) {
        newest = Math.max(newest, statSync(abs, { throwIfNoEntry: false })?.mtimeMs ?? 0);
      }
    }
  };
  walk(dir);
  return newest;
}

function listDirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    noteSuppressedError("design-system-page-copy.list", error, "probe");
    return [];
  }
}

/** HTML pages below `dir` (bounded), skipping copies of the design system itself. */
function htmlPagesBelow(dir: string, found: string[]): void {
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("design-system-page-copy.walk", error, "probe");
    return;
  }
  for (const entry of entries) {
    if (found.length >= MAX_REFRESH_PAGES) return;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== PROJECT_DESIGN_SYSTEM_DIR && !entry.name.startsWith(".")) {
        htmlPagesBelow(abs, found);
      }
    } else if (entry.isFile() && /\.html?$/i.test(entry.name)) found.push(abs);
  }
}

/**
 * The project's `design-system/` changed: every page of its chats that links
 * it gets the new files next to it (the copies are otherwise refreshed only
 * when the page is written again, so a preview would show the old system until
 * then). Fail open; returns the pages whose files were copied.
 */
export function refreshDesignSystemPageCopies(projectRoot: string): string[] {
  const refreshed: string[] = [];
  const chats = path.join(projectRoot, CHATS_DIR);
  for (const session of listDirs(chats)) {
    const pages: string[] = [];
    htmlPagesBelow(path.join(chats, session, CHAT_ARTIFACTS_DIR), pages);
    for (const page of pages) {
      try {
        const html = readFileSync(page, "utf8");
        if (designSystemRefs(html).length === 0) continue;
        if (copyDesignSystemNextToPage(projectRoot, page, html)?.copied.length) {
          refreshed.push(page);
        }
      } catch (error) {
        noteSuppressedError("design-system-page-copy.refresh", error, "best-effort");
      }
    }
  }
  return refreshed;
}
