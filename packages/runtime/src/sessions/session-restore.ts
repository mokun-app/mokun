import { withSessionOrigin } from "./session-message-origin.js";
import { noteRestored } from "./session-prepared-messages.js";
import { subAgentIconKey } from "../agent/presentation/name-generator.js";
import { finishSubAgentRun } from "../agent/presentation/sub-agent-run.js";
import type { SubAgentRunPresentation } from "../contracts/presentation-types.js";
import type { SessionData } from "./session-data.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { TodoItem } from "../tools/todo.js";
import { normalizeTodoListInput, TodoListInputError } from "../tools/todo-list-input.js";
import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { buildCompactionDigest } from "./compaction-digest.js";
import { settleRestoredCheckpoint, type CompactionCheckpoint } from "./compaction-checkpoint.js";
import { compactionRowFields } from "./compaction-row.js";

export function parseTodosFromRaw(
  value: unknown,
  previous: readonly TodoItem[] = [],
  options?: { merge?: unknown }
): TodoItem[] {
  if (value === "" || value === null || value === undefined) return [];
  try {
    return normalizeTodoListInput(value, previous, options);
  } catch (err) {
    // A markdown checklist string is no stored shape any more: it restores no todos.
    if (err instanceof TodoListInputError && typeof value === "string") return [];
    throw err;
  }
}

export { normalizeTodoStatus } from "../tools/todo.js";

/** A stored row that survives restore (role + legacy-welcome filter). */
export function isRestorableStoredMessage(message: { role: string; text?: string }): boolean {
  // Legacy seeded "Welcome to Mokun. …" system messages: drop them on restore
  // so old transcripts don't resurrect the stale microcopy. Real harness notices (errors, crash recovery, controls)
  // are preserved.
  if (
    message.role === "system" &&
    typeof message.text === "string" &&
    message.text.startsWith("Welcome to Mokun.")
  ) {
    return false;
  }
  return (
    message.role === "user" ||
    message.role === "assistant" ||
    message.role === "system" ||
    message.role === "tool"
  );
}

/**
 * Where each stored row lands in the restored array (null = dropped).
 * Persisted next to the transcript so paged reads assign the same ids as a
 * full restore without re-running the filter over the whole session.
 */
export function restoreIndexByPosition(messages: SessionData["messages"]): Array<number | null> {
  const indexes: Array<number | null> = [];
  let next = 0;
  for (const message of messages) {
    if (isRestorableStoredMessage(message)) {
      indexes.push(next);
      next += 1;
    } else {
      indexes.push(null);
    }
  }
  return indexes;
}

/**
 * A restored row keeps the id it was stored under: the turn rail's answer steps and
 * `fetchMessageDetails` name rows by that id. A row stored without one (an old import) is named
 * by its place in the restored array, the same on every read path: a page read and a migration
 * of the stored rows agree with a full restore without seeing the other rows.
 */
function restoredMessageId(stored: SessionData["messages"][number], restoredIndex: number): string {
  return typeof stored.id === "string" && stored.id ? stored.id : `stored-row-${restoredIndex + 1}`;
}

/**
 * Stored rows with the id a restore would give them, for a migration that runs over them
 * before (or instead of) a restore. The input itself when every row has one.
 */
export function withRestoredIds(messages: SessionData["messages"]): SessionData["messages"] {
  const indexes = restoreIndexByPosition(messages);
  let changed = false;
  const named = messages.map((message, i) => {
    const index = indexes[i];
    if (typeof index !== "number") return message;
    const id = restoredMessageId(message, index);
    if (id === message.id) return message;
    changed = true;
    return { ...message, id };
  });
  return changed ? named : messages;
}

/** One restored message: shared by full restore and paged reads. */
export function restoreMessageAs(
  message: SessionData["messages"][number],
  restoredIndex: number
): StoreMessage {
  // The approval mode is per run, not persisted: a plan card from before the
  // restart has nothing left to approve.
  const { planApproval: _answeredByRestart, planSteps: _steps, ...stored } = message;
  const restored: StoreMessage = withSessionOrigin({
    ...stored,
    id: restoredMessageId(message, restoredIndex),
    order: typeof message.order === "number" ? message.order : restoredIndex + 1,
    role: message.role as "user" | "assistant" | "system" | "tool",
    text: message.text,
    createdAt: message.createdAt,
    ...(isSubAgentRun(message.subAgentRun)
      ? { subAgentRun: settleRestoredSubAgentRun(message.subAgentRun) }
      : {}),
    ...settleRestoredCompactionRow(message)
  });
  noteRestored(message, restored);
  return restored;
}

/**
 * A compaction still `running` on disk was cut off by the restart: it failed.
 * A completed one stored before digests gets its digest; either way the row's
 * title is rebuilt from the checkpoint, so older rows also name their count.
 */
function settleRestoredCompactionRow(
  message: SessionData["messages"][number]
): Partial<Pick<StoreMessage, "compaction" | "text" | "noticeArgs">> {
  const checkpoint = message.compaction as CompactionCheckpoint | undefined;
  if (!checkpoint) return {};
  if (checkpoint.status === "running") {
    return compactionRowFields(settleRestoredCheckpoint(checkpoint));
  }
  if (checkpoint.status !== "completed") return {};
  const digest =
    checkpoint.digest ??
    (checkpoint.summary ? buildCompactionDigest(checkpoint.summary) : undefined);
  return compactionRowFields(digest && digest.length > 0 ? { ...checkpoint, digest } : checkpoint);
}

export function restoreSessionMessages(messages: SessionData["messages"]): StoreMessage[] {
  const restored: StoreMessage[] = [];
  for (const message of messages) {
    if (!isRestorableStoredMessage(message)) continue;
    restored.push(restoreMessageAs(message, restored.length));
  }
  return restored;
}

function isSubAgentRun(value: unknown): value is SubAgentRunPresentation {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SubAgentRunPresentation).agentId === "string" &&
    Array.isArray((value as SubAgentRunPresentation).steps)
  );
}

/** Sub-agents never survive a restart: a run still open on disk was interrupted. */
function settleRestoredSubAgentRun(stored: SubAgentRunPresentation): SubAgentRunPresentation {
  const run = stored.icon ? stored : { ...stored, icon: subAgentIconKey(stored.name) };
  if (run.status !== "running") return run;
  const lastSeen = run.steps.reduce(
    (latest, step) => Math.max(latest, step.completedAt ?? step.startedAt),
    run.startedAt
  );
  return finishSubAgentRun(run, "interrupted", lastSeen);
}

export function restoreTodosFromSession(
  session: SessionData,
  restoredMessages: StoreMessage[]
): TodoItem[] {
  const rawTodos = (session as { todos?: unknown }).todos;
  const savedTodos = parseTodosFromRaw(rawTodos);
  if (savedTodos.length > 0) return savedTodos;
  // A saved (even empty) list is the session's own answer; only a session
  // written before the field existed is rebuilt from its history.
  if (Array.isArray(rawTodos)) return [];
  return replayTodos(restoredMessages);
}

const writesTodos = (message: StoreMessage): boolean =>
  (message.toolCalls ?? []).some((call) => call.function?.name === "update_todo_list");

/**
 * The task list of a chat cut back to its first `kept` messages: as it stood there.
 * A list the cut part never wrote stays, with what the user took out of it.
 */
export function todosAfterCut(
  todos: TodoItem[],
  messages: readonly StoreMessage[],
  kept: number
): TodoItem[] {
  if (!messages.slice(kept).some(writesTodos)) return todos;
  return replayTodos(messages.slice(0, kept));
}

/**
 * Replays the list in order, as the live bridge applied it: a `merge: true` patch
 * is not the whole list, and an empty write never clears a standing list.
 */
function replayTodos(messages: readonly StoreMessage[]): TodoItem[] {
  let todos: TodoItem[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" || !Array.isArray(message.toolCalls)) continue;
    for (const call of message.toolCalls) {
      if (call.function?.name !== "update_todo_list") continue;
      try {
        const args = parseNormalizedToolArguments(call.function.arguments, {
          toolName: "update_todo_list"
        });
        const next = parseTodosFromRaw(args.todos, todos, { merge: args.merge });
        if (next.length > 0) todos = next;
      } catch (error) {
        // ignore malformed historical tool args
        noteSuppressedError("session-restore.restoreTodosFromSession", error, "probe");
      }
    }
  }
  return todos;
}
