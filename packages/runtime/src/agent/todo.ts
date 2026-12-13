/**
 * Session todo progress plane.
 *
 * Invariants (Todo Progress Plane — gold standard):
 * 1. Canonical in-memory/store shape is always structured `TodoItem[]`
 *    (stable `id`, typed `status`, optional `kind`).
 */

import { createHash } from "node:crypto";

export type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled";

/** Structured obligation class — NOT inferred from content. */
export type TodoKind = "work" | "verify_project" | "verify_runtime";

export interface TodoItem {
  id: string;
  content: string;
  status: TodoStatus;
  /** Default when omitted: work. Never regex-backfill from content in production. */
  kind?: TodoKind;
  /**
   * Ask/submit obligation epoch. Prior-epoch todos stay visible but do not
   * block Done or appear in the task-tracker / resume mandate
   * (`todo-obligation-scope.ts`).
   */
  obligationEpochId?: string;
}

/** Draft item before stable id assignment (write-path input). */
export type TodoDraft = Omit<TodoItem, "id"> & { id?: string };

const TODO_KINDS = new Set<TodoKind>(["work", "verify_project", "verify_runtime"]);

/**
 * A todo's text without the list markup a model leaves in it ("- [x] 1. …"):
 * checkbox, number and bullet prefixes only. The status lives in `status`, so
 * no status word is ever removed from the text.
 */
export function stripTodoListMarkers(raw: string): string {
  return raw.replace(/^(?:[-*]\s+)?(?:\[[ xX-]\]\s+)?(?:\d+[.)]\s+)?/, "").trim();
}

export function normalizeTodoKind(value: unknown): TodoKind | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toLowerCase();
  return TODO_KINDS.has(trimmed as TodoKind) ? (trimmed as TodoKind) : undefined;
}

export function normalizeTodoStatus(value: unknown): TodoStatus {
  return value === "completed" ||
    value === "in_progress" ||
    value === "pending" ||
    value === "cancelled"
    ? value
    : "pending";
}

export function effectiveKind(todo: Pick<TodoItem, "kind">): TodoKind {
  return todo.kind ?? "work";
}

export function isVerifyKind(kind: TodoKind): boolean {
  return kind === "verify_project" || kind === "verify_runtime";
}

function stableContentHash(content: string): string {
  return createHash("sha1").update(content.trim()).digest("hex").slice(0, 8);
}

function contentMatchKey(content: string, obligationEpochId?: string): string {
  return `${obligationEpochId ?? ""}\0${content.trim()}`;
}

/**
 * Assign stable ids across a full-list replace.
 * Prefer supplied unique ids; else preserve previous id by content (+ epoch);
 * else mint `todo-${hash(content)}-${index}`.
 */
export function assignTodoIds(
  previous: readonly TodoItem[],
  next: readonly TodoDraft[]
): TodoItem[] {
  const usedIds = new Set<string>();
  const prevUnused = previous.map((t) => t);

  const takePreviousById = (id: string): TodoItem | undefined => {
    const idx = prevUnused.findIndex((t) => t.id === id);
    if (idx < 0) return undefined;
    return prevUnused.splice(idx, 1)[0];
  };

  const takePreviousByContent = (
    content: string,
    obligationEpochId?: string
  ): TodoItem | undefined => {
    const exactKey = contentMatchKey(content, obligationEpochId);
    let idx = prevUnused.findIndex(
      (t) => contentMatchKey(t.content, t.obligationEpochId) === exactKey
    );
    if (idx < 0) {
      const trimmed = content.trim();
      idx = prevUnused.findIndex((t) => t.content.trim() === trimmed);
    }
    if (idx < 0) return undefined;
    return prevUnused.splice(idx, 1)[0];
  };

  return next.map((draft, index) => {
    let id: string | undefined;
    let inherited: TodoItem | undefined;
    const suppliedId =
      typeof draft.id === "string" && draft.id && !usedIds.has(draft.id) ? draft.id : undefined;

    // Prefer a supplied id only when it already exists in previous — otherwise
    // content match wins so executor-minted hash ids do not break preservation.
    if (suppliedId && previous.some((t) => t.id === suppliedId)) {
      id = suppliedId;
      inherited = takePreviousById(suppliedId);
    }

    if (!id) {
      const matched = takePreviousByContent(draft.content, draft.obligationEpochId);
      if (matched && !usedIds.has(matched.id)) {
        id = matched.id;
        inherited = matched;
      }
    }

    if (!id && suppliedId) {
      id = suppliedId;
    }

    if (!id) {
      const base = `todo-${stableContentHash(draft.content)}-${index}`;
      id = base;
      let suffix = 0;
      while (usedIds.has(id)) {
        suffix += 1;
        id = `${base}-${suffix}`;
      }
    }

    usedIds.add(id);
    // Inherit kind when the model omits it on a status/content-preserving replace;
    // otherwise local models silently demote verify_* → work and bypass evidence.
    const kind = draft.kind ?? inherited?.kind;
    const content = draft.content.trim() ? draft.content : (inherited?.content ?? draft.content);
    return {
      id,
      content,
      status: draft.status,
      ...(kind ? { kind } : {}),
      ...(draft.obligationEpochId
        ? { obligationEpochId: draft.obligationEpochId }
        : inherited?.obligationEpochId
          ? { obligationEpochId: inherited.obligationEpochId }
          : {})
    };
  });
}

export type TodoWriteMode = "merge" | "replace";

/** Claude TodoWrite `merge` wire values, including string booleans from local models. */
export function coerceTodoMergeFlag(value: unknown): boolean | undefined {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return undefined;
}

/**
 * Snapshot replace unless the write is a patch of existing items.
 * Explicit merge true/false always wins. Omitted merge + every incoming item
 * matches an existing id or content → merge (keep unmentioned items).
 */
export function resolveTodoWriteMode(
  previous: readonly TodoItem[],
  drafts: readonly TodoDraft[],
  mergeFlag?: boolean
): TodoWriteMode {
  if (mergeFlag === true) return "merge";
  if (mergeFlag === false) return "replace";
  if (previous.length === 0 || drafts.length === 0) return "replace";
  const allMatchExisting = drafts.every((draft) =>
    previous.some(
      (item) =>
        (draft.id !== undefined && item.id === draft.id) ||
        (draft.content.trim() !== "" && item.content.trim() === draft.content.trim())
    )
  );
  return allMatchExisting ? "merge" : "replace";
}

/**
 * Claude TodoWrite merge: update matching items (id, then content), append the
 * rest, keep unmentioned previous items.
 */
export function mergeTodoLists(
  previous: readonly TodoItem[],
  drafts: readonly TodoDraft[]
): TodoItem[] {
  const next = previous.map((item) => ({ ...item }));
  for (const draft of drafts) {
    const idx = next.findIndex(
      (item) =>
        (draft.id !== undefined && item.id === draft.id) ||
        (draft.content.trim() !== "" && item.content.trim() === draft.content.trim())
    );
    if (idx >= 0) {
      const prev = next[idx]!;
      const content = draft.content.trim() ? draft.content : prev.content;
      const kind = draft.kind ?? prev.kind;
      next[idx] = {
        id: prev.id,
        content,
        status: draft.status,
        ...(kind ? { kind } : {}),
        ...(draft.obligationEpochId
          ? { obligationEpochId: draft.obligationEpochId }
          : prev.obligationEpochId
            ? { obligationEpochId: prev.obligationEpochId }
            : {})
      };
      continue;
    }
    next.push(...assignTodoIds(next, [draft]));
  }
  return next;
}

/**
 * Format the current todo list as an ephemeral tail reminder (status mirror).
 * Doctrine lives on the `update_todo_list` tool description — keep this compact.
 */
export function formatTodoListForPrompt(todos: TodoItem[]): string {
  // Empty list: suppress — tool description owns "when to create".
  if (todos.length === 0) return "";

  const completed = todos.filter((t) => t.status === "completed").length;
  const inProgress = todos.filter((t) => t.status === "in_progress");
  const pending = todos.filter((t) => t.status === "pending");

  const lines = todos.map((t) => {
    const mark =
      t.status === "completed"
        ? "✓"
        : t.status === "in_progress"
          ? "▶"
          : t.status === "cancelled"
            ? "○"
            : "•";
    const kindTag = t.kind && t.kind !== "work" ? ` [${t.kind}]` : "";
    return `  ${mark} ${t.content}${kindTag}`;
  });

  const mandate =
    inProgress.length > 0
      ? "Update status in the same response as the next step's tools (merge: true, or send only the items that changed)."
      : pending.length > 0
        ? "No step is in_progress — mark the next step in_progress when you act on it."
        : "";

  const body = `Task list (${completed}/${todos.length} done):\n${lines.join("\n")}`;
  return mandate ? `${body}\n${mandate}` : body;
}
