/**
 * The pages a project's browser panes visited, kept on disk in Mokun's own
 * config folder (never in the workspace: the sandboxed shell can write that),
 * keyed by the project root. One file serves every chat of every project; a
 * save merges with what another pane wrote since, newest visit winning.
 * Addresses are stored the way the pane state shows them (token values
 * redacted). Incognito chats get no store at all.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { isFaviconDataUrl } from "../../utils/favicon-image.js";
import { faviconOriginKey } from "./browser-pane-favicon-origin.js";

const RECENT_PAGES_FILE = "browser-recent-pages.json";

/**
 * Pages kept per project; the least recently visited go first.
 * @provenance cap
 */
export const RECENT_PAGES_MAX = 500;

export interface RecentPage {
  url: string;
  title: string;
  /** Last visit, ms since epoch. */
  at: number;
  /** The site's icon (`browser-pane-favicon-image.ts`); stored once per origin, on its newest page. */
  favicon?: string;
}

/** Where a pane's visits persist; absent for a chat that leaves nothing behind. */
export interface RecentPagesStore {
  load(): RecentPage[];
  /** Merge `pages` into what the store holds. */
  save(pages: readonly RecentPage[]): void;
}

type RecentFile = { version: 1; projects: Record<string, RecentPage[]> };

function projectKey(projectRoot: string): string {
  try {
    return realpathSync(projectRoot);
  } catch (error) {
    noteSuppressedError("browser-pane-recent-pages.projectKey", error, "probe");
    return path.resolve(projectRoot);
  }
}

function pageOf(value: unknown): RecentPage | null {
  if (!isRecord(value) || typeof value.url !== "string" || value.url === "") return null;
  const at = typeof value.at === "number" && Number.isFinite(value.at) ? value.at : 0;
  return {
    url: value.url,
    title: typeof value.title === "string" ? value.title : "",
    at,
    ...(isFaviconDataUrl(value.favicon) ? { favicon: value.favicon } : {})
  };
}

function readFile(file: string): RecentFile {
  const empty: RecentFile = { version: 1, projects: {} };
  if (!existsSync(file)) return empty;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isRecord(parsed) || !isRecord(parsed.projects)) return empty;
    const projects: Record<string, RecentPage[]> = {};
    for (const [root, pages] of Object.entries(parsed.projects)) {
      if (Array.isArray(pages)) {
        projects[root] = pages.map(pageOf).filter((page): page is RecentPage => page !== null);
      }
    }
    return { version: 1, projects };
  } catch (error) {
    noteSuppressedError("browser-pane-recent-pages.read", error, "probe");
    return empty;
  }
}

/**
 * An origin's icon sits on its newest page only: every other page of that
 * origin drops it, so the file holds one icon per site.
 */
function iconsOnNewestPerOrigin(pages: readonly RecentPage[]): RecentPage[] {
  const icon = new Map<string, string>();
  const holder = new Map<string, string>();
  for (const page of pages) {
    const origin = faviconOriginKey(page.url);
    if (origin === null) continue;
    holder.set(origin, page.url);
    if (page.favicon) icon.set(origin, page.favicon);
  }
  return pages.map(({ favicon: _own, ...page }) => {
    const origin = faviconOriginKey(page.url);
    const favicon =
      origin !== null && holder.get(origin) === page.url ? icon.get(origin) : undefined;
    return favicon ? { ...page, favicon } : page;
  });
}

/** `incoming` over `held` by address (the newer visit wins), newest last, bounded. */
export function mergeRecentPages(
  held: readonly RecentPage[],
  incoming: readonly RecentPage[]
): RecentPage[] {
  const byUrl = new Map<string, RecentPage>();
  for (const page of [...held, ...incoming]) {
    const known = byUrl.get(page.url);
    if (!known || page.at >= known.at) byUrl.set(page.url, page);
  }
  const newestLast = [...byUrl.values()].sort((a, b) => a.at - b.at).slice(-RECENT_PAGES_MAX);
  return iconsOnNewestPerOrigin(newestLast);
}

export function createRecentPagesStore(configDir: string, projectRoot: string): RecentPagesStore {
  const file = path.join(configDir, RECENT_PAGES_FILE);
  const key = projectKey(projectRoot);
  return {
    load: () => readFile(file).projects[key] ?? [],
    save: (pages) => {
      const stored = readFile(file);
      stored.projects[key] = mergeRecentPages(stored.projects[key] ?? [], pages);
      try {
        writeFileAtomic(file, `${JSON.stringify(stored)}\n`, { durable: false });
      } catch (error) {
        noteSuppressedError("browser-pane-recent-pages.save", error, "best-effort");
      }
    }
  };
}
