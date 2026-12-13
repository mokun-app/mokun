// ── Run chats in the chat list ──────────────────────────────────────────────
// A chat with a run origin belongs to the chat list only while it matters
// (`isListedInChatList`: waiting, failed, started with `@`, or opened by the
// user); the rest stays in its agent's run history. Chats without an origin are
// never touched.
import { isListedInChatList, type AgentRunRecord, type SessionMeta } from "@mokun/runtime";

import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { agentRunHub } from "./agent-run-hub.js";

export function filterRunChats<T extends Pick<SessionMeta, "id" | "origin" | "openedAt">>(
  ctx: GuiRuntimeContext,
  rows: readonly T[],
  keepId: string
): T[] {
  if (!rows.some((row) => row.origin)) return [...rows];
  const { ledger } = agentRunHub(ctx);
  return rows.filter((row) => {
    if (!row.origin || row.id === keepId) return true;
    const recorded = ledger.get(row.id);
    const openedAt = row.openedAt ? Date.parse(row.openedAt) : undefined;
    if (recorded && openedAt !== undefined) ledger.noteOpened(row.id, openedAt);
    const run: AgentRunRecord = {
      sessionId: row.id,
      agent: row.origin.agent,
      trigger: row.origin.trigger,
      startedAt: recorded?.startedAt ?? 0,
      // A run the ledger lost track of is not waiting or failed as far as we know.
      status: recorded?.status ?? "completed",
      ...(openedAt !== undefined && Number.isFinite(openedAt) ? { openedAt } : {})
    };
    return isListedInChatList(run);
  });
}
