// ── Run chat ────────────────────────────────────────────────────────────────
// Which chat a run lands in: a new one per run, or — for `session: same` — the
// agent's persistent chat (recorded in the ledger, recreated when deleted).
import { finalAnswerOf } from "../sub-agent/quiet-run.js";
import { isTerminalStatus } from "./run-policy.js";
import { normalizeComposerQueueItem } from "../composer-queue.js";
import { sessionActivityOf } from "../session/session-activity.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { RunChatHost, RunChatScope, RunSessions } from "./run-host-views.js";
import type { RunHubHost } from "./agent-run-hub.js";
import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";

import type { AgentProject } from "./agent-catalog.js";
import { clearRunPowers } from "./agent-run-grants.js";
import { agentRunHub } from "./agent-run-hub.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";

export interface RunChat<S extends RunChatScope = RunChatScope> {
  sessionId: string;
  scope: S;
  opened: NonNullable<ReturnType<RunSessions["open"]>>;
  /** The agent's persistent chat, not a fresh one. */
  reused: boolean;
}

function open<S extends RunChatScope>(ctx: RunChatHost<S>, sessionId: string) {
  const opened = ctx.runSessions.open(sessionId);
  const scope = opened ? ctx.sessionHost.get(sessionId) : undefined;
  return opened && scope ? { opened, scope } : null;
}

export function acquireRunChat<S extends RunChatScope>(
  ctx: RunChatHost<S>,
  ledger: Pick<AgentRunLedger, "sameChatOf" | "setSameChat">,
  entry: Pick<AgentCatalogEntry, "name" | "session">,
  home: AgentProject,
  options: { ownFolder: boolean }
): RunChat<S> {
  // A run with a worktree of its own cannot continue a chat that works elsewhere.
  const same = entry.session === "same" && !options.ownFolder;
  const known = same ? ledger.sameChatOf(home.root, entry.name) : undefined;
  const existing = known ? open(ctx, known) : null;
  if (known && existing) return { sessionId: known, ...existing, reused: true };
  const { sessionId } = ctx.doCreateSession(false, home.root, { background: true });
  const created = open(ctx, sessionId);
  if (!created) throw new Error("The run chat could not be opened.");
  if (same) ledger.setSameChat(home.root, entry.name, sessionId);
  return { sessionId, ...created, reused: false };
}

/** A run that arrives while the chat is still answering waits in its composer queue; returns the queue item's id. */
export function enqueueRun(
  ctx: Pick<RunChatHost, "attachments">,
  scope: RunChatScope,
  text: string,
  attachments: readonly string[] = [],
  untrustedInput?: SubmitUntrustedInput
): string | null {
  const summaries = ctx.attachments.describe(attachments);
  const images = summaries.filter((s) => s.kind === "image").map((s) => s.id);
  const documents = summaries.filter((s) => s.kind !== "image").map((s) => s.id);
  const item = normalizeComposerQueueItem({
    text,
    ...(images.length > 0 ? { imageAttachmentIds: images } : {}),
    ...(documents.length > 0 ? { documentAttachmentIds: documents } : {}),
    ...(untrustedInput ? { untrustedInput } : {})
  });
  if (!item) return null;
  scope.controller.enqueueComposerFollowUp(item);
  return item.id;
}

/**
 * Follow a run that waits in its chat's queue: it takes its powers when its own
 * turn begins, settles by its item's id when that turn ends (before the next
 * queued item starts), and is forgotten when the item leaves the queue unrun.
 */
export function watchQueuedRun(
  ctx: RunHubHost & Pick<RunChatHost, "ipcServer">,
  scope: RunChatScope,
  run: { sessionId: string; queuedItemId: string; takePowers: () => void }
): void {
  const { sessionId, queuedItemId } = run;
  const { ledger } = agentRunHub(ctx);
  const items = scope.controller.flushItems;
  const stopBegin = items.onBegin((id) => {
    if (id !== queuedItemId) return;
    stopBegin();
    run.takePowers();
  });
  const stopSettled = items.onSettled((id) => {
    if (id !== queuedItemId) return;
    stopWatching();
    ledger.update(sessionId, { queuedItemId: undefined });
    const state = scope.store.getState();
    ledger.applyActivity(sessionId, sessionActivityOf(state), Date.now(), () =>
      finalAnswerOf(state.messages)
    );
    const record = ledger.get(sessionId);
    if (record && isTerminalStatus(record.status)) clearRunPowers(ctx, sessionId);
    ctx.ipcServer.broadcastSessionListUpdated();
  });
  // An item removed or cleared from the queue never settles: its listener ends with it.
  const stopStore = scope.store.subscribe(() => {
    if (items.phase(queuedItemId) === "gone") stopWatching();
  });
  const stopWatching = (): void => {
    stopBegin();
    stopSettled();
    stopStore();
  };
}
