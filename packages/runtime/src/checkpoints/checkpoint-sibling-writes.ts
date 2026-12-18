/**
 * Files another conversation of the same checkout wrote while this one's run
 * was going. Every conversation's checkpoint runs sit in one store per
 * workspace, so the overlap needs no session wiring: a sibling's run counts
 * when it changed after this conversation's newest run began (two chats
 * writing at the same time), never for a chat that finished before.
 */
import path from "node:path";

import { checkpointStoreOf } from "./checkpoint-run-store.js";

export interface SiblingWrite {
  /** The path as the caller named it. */
  path: string;
  /** The conversation whose run recorded a write there. */
  sessionId: string;
}

export function concurrentSiblingWrites(
  workspaceRoot: string,
  ownSessionId: string,
  relPaths: readonly string[]
): SiblingWrite[] {
  if (!ownSessionId || relPaths.length === 0) return [];
  const store = checkpointStoreOf(workspaceRoot);
  const runs = store.list();
  const own = runs.find((run) => run.sessionId === ownSessionId);
  if (!own) return [];
  const wanted = new Map(relPaths.map((rel) => [path.resolve(workspaceRoot, rel), rel]));
  const found = new Map<string, SiblingWrite>();
  for (const run of runs) {
    if (!run.sessionId || run.sessionId === ownSessionId) continue;
    if (store.lastChangedAt(run.runId) < own.startedAt) continue;
    for (const entry of store.read(run.runId)?.files ?? []) {
      const rel = wanted.get(path.resolve(workspaceRoot, entry.relPath));
      if (rel !== undefined && !found.has(`${rel}\0${run.sessionId}`)) {
        found.set(`${rel}\0${run.sessionId}`, { path: rel, sessionId: run.sessionId });
      }
    }
  }
  return [...found.values()];
}
