import { noteRestored } from "./session-prepared-messages.js";
import { subAgentIconKey } from "./sub-agent/name-generator.js";
import { finishSubAgentRun } from "./presentation/sub-agent-run.js";
import type { SubAgentRunPresentation } from "./presentation/types.js";
import type { SessionData } from "./theme.js";
import type { StoreMessage } from "./agent-store.js";
import { assignTodoIds, type TodoItem, type TodoStatus } from "./todo.js";
import { normalizeTodoListInput, TodoListInputError } from "../tools/todo-list-input.js";
import { parseNormalizedToolArguments } from "../tools/tool-arg-normalize.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { buildCompactionDigest } from "./presentation/compaction-digest.js";
import { settleRestoredCheckpoint, type CompactionCheckpoint } from "./compaction-checkpoint.js";
import { compactionRowFields } from "./agent-store-compaction-reducers.js";

/** Read-only migration for markdown session todos — not a live write path. */
function migrateLegacyTodoMarkdown(
  markdown: string,
  previous: readonly TodoItem[] = []
): TodoItem[] {
  const drafts: Array<{ content: string; status: TodoStatus }> = [];
  for (const line of markdown.replace(/\r\n|\n|\r/g, "\n").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(?:(?:[-*]|\d+[.)])\s*)?\[([ xX\-~])\]\s*(.+)$/);
    if (!match?.[2]) continue;
    const statusChar = match[1]!.toLowerCase();
    const status: TodoStatus =
      statusChar === "x"
        ? "completed"
        : statusChar === "-"
          ? "in_progress"
          : statusChar === "~"
            ? "cancelled"
            : "pending";
    drafts.push({ content: match[2].trim(), status });
  }
  return assignTodoIds(previous, drafts);
}

export function parseTodosFromRaw(
  value: unknown,
  previous: readonly TodoItem[] = [],
  options?: { merge?: unknown }
): TodoItem[] {
  if (value === "" || value === null || value === undefined) return [];
  try {
    return normalizeTodoListInput(value, previous, options);
  } catch (err) {
    if (err instanceof TodoListInputError && typeof value === "string") {
      return migrateLegacyTodoMarkdown(value, previous);
    }
    throw err;
  }
}

export { normalizeTodoStatus } from "./todo.js";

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
 * `fetchMessageDetails` name rows by that id, and a page read must agree with a full restore
 * without seeing the other pages. Only a row stored without one (an old import) is keyed by its
 * place in the restored array.
 */
function restoredMessageId(
  stored: SessionData["messages"][number],
  restoredIndex: number,
  idPrefix: string
): string {
  return typeof stored.id === "string" && stored.id
    ? stored.id
    : `${idPrefix}-${restoredIndex + 1}`;
}

/** One restored message: shared by full restore and paged reads. */
export function restoreMessageAs(
  message: SessionData["messages"][number],
  restoredIndex: number,
  idPrefix: string
): StoreMessage {
  // The approval mode is per run, not persisted: a plan card from before the
  // restart has nothing left to approve.
  const { planApproval: _answeredByRestart, ...stored } = message;
  const restored: StoreMessage = {
    ...stored,
    id: restoredMessageId(message, restoredIndex, idPrefix),
    order: typeof message.order === "number" ? message.order : restoredIndex + 1,
    role: message.role as "user" | "assistant" | "system" | "tool",
    text: message.text,
    createdAt: message.createdAt,
    ...(isSubAgentRun(message.subAgentRun)
      ? { subAgentRun: settleRestoredSubAgentRun(message.subAgentRun) }
      : {}),
    ...settleRestoredCompactionRow(message)
  };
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

export function restoreSessionMessages(
  messages: SessionData["messages"],
  idPrefix: string
): StoreMessage[] {
  const restored: StoreMessage[] = [];
  for (const message of messages) {
    if (!isRestorableStoredMessage(message)) continue;
    restored.push(restoreMessageAs(message, restored.length, idPrefix));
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

  // Replay in order, as the live bridge applied them: a `merge: true` patch
  // is not the whole list, and an empty write never clears a standing list.
  let todos: TodoItem[] = [];
  for (const message of restoredMessages) {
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
