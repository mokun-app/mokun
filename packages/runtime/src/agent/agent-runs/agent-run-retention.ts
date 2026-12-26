// ── Run retention ───────────────────────────────────────────────────────────
// The last runs of an agent stay in its history; older finished runs the
// user never opened are archived (hidden from the chat list, never deleted).
// The pick is the runtime's (`pickRunsToArchive`); this files the chats and
// remembers that it did.
import { fileSession } from "../../sessions/session-store.js";
import { pickRunsToArchive } from "./run-policy.js";

import type { AgentRunLedger } from "./agent-run-ledger.js";

/** Archives what the retention picks; returns the session ids handled. */
export function applyRunRetention(ledger: Pick<AgentRunLedger, "all" | "updateMany">): string[] {
  // A skipped or blocked occurrence is a ledger line, not a chat.
  const runs = ledger.all().filter((run) => run.status !== "skipped" && run.status !== "blocked");
  // The last runs stay per agent of a project: two projects may use one agent name.
  const groups = new Map<string, typeof runs>();
  for (const run of runs) {
    const key = `${run.projectRoot}\n${run.agent}`;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  const picked = [...groups.values()].flatMap((group) => pickRunsToArchive(group));
  // A chat with no saved file (it never got a message) has nothing to file.
  for (const sessionId of picked) fileSession(sessionId, { archived: true });
  // One write for the whole batch: every update would notify and rewrite the file.
  if (picked.length > 0) ledger.updateMany(picked, { archived: true });
  return picked;
}
