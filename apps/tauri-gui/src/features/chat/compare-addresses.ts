/**
 * The addresses of running apps the user compared a mockup with: the
 * project's recent pages in the runtime (`browserPaneRecentPages`, the same
 * list the browser pane's start page shows). A list an earlier version kept in
 * browser storage per workspace is handed to the runtime once and then dropped.
 */

import { MAX_REMEMBERED_ADDRESSES, rememberAddress } from "../../domain/compare-app.js";
import type { RecentPagesAnswer } from "../../domain/browser-launchpad.js";

const LEGACY_PREFIX = "mokun.compareAddresses.";

/** The runtime's recent-pages call (`askRecentPages` bound to a chat). */
export type AskRecentPages = (params: {
  limit?: number;
  add?: Array<{ url: string; title?: string }>;
}) => Promise<RecentPagesAnswer | null>;

export interface CompareAddresses {
  /** Remembered addresses, newest first; empty when the runtime is out of reach. */
  read: () => Promise<string[]>;
  /** Remembers a compared address; answers the list including it. */
  remember: (address: string, current: readonly string[]) => Promise<string[]>;
}

function readLegacy(workspaceRoot: string | null): string[] {
  if (!workspaceRoot) return [];
  try {
    const parsed: unknown = JSON.parse(
      globalThis.localStorage?.getItem(LEGACY_PREFIX + workspaceRoot) ?? "[]"
    );
    return Array.isArray(parsed)
      ? parsed
          .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
          .slice(0, MAX_REMEMBERED_ADDRESSES)
      : [];
  } catch {
    return [];
  }
}

function dropLegacy(workspaceRoot: string | null): void {
  if (!workspaceRoot) return;
  try {
    globalThis.localStorage?.removeItem(LEGACY_PREFIX + workspaceRoot);
  } catch {
    // Storage unavailable: nothing was kept there either.
  }
}

const urls = (answer: RecentPagesAnswer): string[] =>
  answer.pages.slice(0, MAX_REMEMBERED_ADDRESSES).map((page) => page.url);

export function runtimeCompareAddresses(
  ask: AskRecentPages,
  workspaceRoot: string | null
): CompareAddresses {
  return {
    read: async () => {
      const legacy = readLegacy(workspaceRoot);
      // Oldest first, so the newest of the old list ends up the latest page.
      const answer = await ask({
        limit: MAX_REMEMBERED_ADDRESSES,
        ...(legacy.length > 0 ? { add: [...legacy].reverse().map((url) => ({ url })) } : {})
      });
      if (!answer) return legacy;
      dropLegacy(workspaceRoot);
      return urls(answer);
    },
    remember: async (address, current) => {
      const trimmed = address.trim();
      const answer = await ask({ limit: MAX_REMEMBERED_ADDRESSES, add: [{ url: trimmed }] });
      return answer ? urls(answer) : rememberAddress(current, trimmed);
    }
  };
}
