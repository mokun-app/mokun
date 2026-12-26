/**
 * Snapshot a URL and diff against the last snapshot in this workspace.
 * On-demand only — not a background daemon.
 */

import { openValidatedOutputDir } from "../../../utils/harness-fs.js";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { extractMarkdownTitle, resolveWorkspaceOutputPath } from "./web-collect-records.js";
import { validateFetchUrl } from "../../web/web-search.js";
import { fetchWithPrefetchCache } from "./web-prefetch-cache.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { writeFileAtomic } from "../../../utils/atomic-write.js";

import { truncate } from "../../../utils/text-utils.js";
interface MonitorSnapshot {
  url: string;
  fetchedAt: number;
  hash: string;
  title?: string;
  content: string;
}

function lineDiff(previous: string, current: string): { added: string[]; removed: string[] } {
  const prev = new Set(previous.split(/\r?\n/));
  const next = new Set(current.split(/\r?\n/));
  const added: string[] = [];
  const removed: string[] = [];
  for (const line of next) {
    if (!prev.has(line) && line.trim()) added.push(line.slice(0, 200));
    if (added.length >= 8) break;
  }
  for (const line of prev) {
    if (!next.has(line) && line.trim()) removed.push(line.slice(0, 200));
    if (removed.length >= 8) break;
  }
  return { added, removed };
}

export async function handleWebMonitor(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WebToolHandlerDeps
): Promise<string> {
  const url = typeof args.url === "string" ? args.url.trim() : "";
  if (!url) {
    return JSON.stringify({ success: false, error: "web_monitor requires an http(s) `url`." });
  }
  const validation = validateFetchUrl(url);
  if (!validation.ok) {
    return JSON.stringify({ success: false, error: validation.reason, url });
  }
  const page = await fetchWithPrefetchCache(workspaceRoot, url, deps.webSearch.fetchUrl, {
    skipCache: true
  });
  if (page.failure !== undefined) {
    return JSON.stringify({ success: false, url, error: page.failure });
  }
  const key = createHash("sha256")
    .update(page.finalUrl || url)
    .digest("hex")
    .slice(0, 16);
  let dest: { abs: string; rel: string };
  try {
    dest = resolveWorkspaceOutputPath(
      workspaceRoot,
      args.path,
      path.posix.join(".mokun", "web-monitor", `${key}.json`),
      { grants: deps.grants, deliverableScope: deps.deliverableScope }
    );
  } catch (error) {
    return JSON.stringify({
      success: false,
      error: unknownErrorMessage(error, "web_monitor path escaped the workspace")
    });
  }
  let previous: MonitorSnapshot | null = null;
  if (existsSync(dest.abs)) {
    try {
      previous = JSON.parse(readFileSync(dest.abs, "utf8")) as MonitorSnapshot;
    } catch {
      previous = null;
    }
  }
  const snapshot: MonitorSnapshot = {
    url: page.finalUrl || url,
    fetchedAt: Date.now(),
    hash: createHash("sha256").update(page.content).digest("hex"),
    content: truncate(page.content, 80_000, "")
  };
  const title = extractMarkdownTitle(page.content);
  if (title) snapshot.title = title;
  await openValidatedOutputDir(workspaceRoot, dest.abs);
  deps.checkpointManager?.recordBeforeWrite(dest.rel);
  writeFileAtomic(dest.abs, JSON.stringify(snapshot));
  const changed = !previous || previous.hash !== snapshot.hash;
  const diff = previous ? lineDiff(previous.content, snapshot.content) : { added: [], removed: [] };
  const destRel = dest.rel;
  return JSON.stringify({
    success: true,
    url: snapshot.url,
    path: destRel,
    writtenPaths: [destRel],
    changed,
    previousHash: previous?.hash ?? null,
    currentHash: snapshot.hash,
    title: snapshot.title ?? null,
    ...(changed && previous ? { added: diff.added, removed: diff.removed } : {})
  });
}
