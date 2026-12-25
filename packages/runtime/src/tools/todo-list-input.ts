import {
  assignTodoIds,
  coerceTodoMergeFlag,
  mergeTodoLists,
  normalizeTodoKind,
  normalizeTodoStatus,
  resolveTodoWriteMode,
  stripTodoListMarkers,
  type TodoDraft,
  type TodoItem
} from "./todo.js";
import { coerceLooseJsonValue } from "../agent/dialect/tool-arg-json.js";

const TODO_ITEM_KEYS: ReadonlySet<string> = new Set([
  "id",
  "content",
  "status",
  "kind",
  "obligationEpochId"
]);

/** The one string an item carries beyond its declared keys: the model's name for `content`. */
function soleExtraText(record: Record<string, unknown>): string | undefined {
  const extras = Object.entries(record).filter(
    ([key, value]) => !TODO_ITEM_KEYS.has(key) && typeof value === "string" && value.trim()
  );
  return extras.length === 1 ? (extras[0]![1] as string) : undefined;
}

function draftFromTodoItem(item: unknown): TodoDraft | null {
  if (typeof item === "string") {
    const trimmed = item.trim();
    if (!trimmed) return null;
    // Checkbox line embedded in a string array element.
    const checkboxMatch = trimmed.match(/^(?:(?:[-*]|\d+[.)])\s*)?\[([ xX\-~])\]\s*(\S.*)$/);
    if (checkboxMatch?.[2]) {
      const statusChar = checkboxMatch[1]!.toLowerCase();
      const content = checkboxMatch[2].trim();
      if (!content) return null;
      const status =
        statusChar === "x"
          ? ("completed" as const)
          : statusChar === "-"
            ? ("in_progress" as const)
            : statusChar === "~"
              ? ("cancelled" as const)
              : ("pending" as const);
      return { content, status };
    }
    return { content: trimmed, status: "pending" };
  }
  if (!item || typeof item !== "object") return null;
  const record = item as Record<string, unknown>;
  const rawContent = record.content ?? soleExtraText(record) ?? "";
  const content =
    typeof rawContent === "string"
      ? stripTodoListMarkers(rawContent)
      : typeof rawContent === "number" || typeof rawContent === "boolean"
        ? String(rawContent).trim()
        : "";
  const obligationEpochId =
    typeof record.obligationEpochId === "string" && record.obligationEpochId
      ? record.obligationEpochId
      : undefined;
  const kind = normalizeTodoKind(record.kind);
  const id = coerceTodoId(record.id);
  if (!content && !id) return null;
  const rawStatus = record.status;
  const status =
    rawStatus === "done"
      ? "completed"
      : rawStatus === "active"
        ? "in_progress"
        : normalizeTodoStatus(rawStatus);
  return {
    ...(id ? { id } : {}),
    content,
    status,
    ...(kind ? { kind } : {}),
    ...(obligationEpochId ? { obligationEpochId } : {})
  };
}

/** Accept numeric ids from local models (`1` → `"1"`). */
function coerceTodoId(value: unknown): string | undefined {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

/** Typed rejection when update_todo_list receives legacy markdown checklist input. */
export class TodoListInputError extends Error {
  readonly code = "todo_list_input_rejected" as const;

  constructor(message: string) {
    super(message);
    this.name = "TodoListInputError";
  }
}

/**
 * Canonical update_todo_list write-path normalizer (array-only).
 * Accepts array of objects or stringified JSON arrays.
 * `merge: true` (Claude TodoWrite) patches existing items; omitted merge
 * still patches when every incoming item matches an existing id/content.
 */
export function normalizeTodoListInput(
  value: unknown,
  previous: readonly TodoItem[] = [],
  options?: { merge?: unknown; strict?: boolean }
): TodoItem[] {
  const coerced = coerceLooseJsonValue(value);
  if (typeof coerced === "string") {
    throw new TodoListInputError(
      "todos must be an array of { content, status, id?, kind? } objects — markdown checklist strings are no longer accepted"
    );
  }
  if (!Array.isArray(coerced)) return [];
  const drafts: TodoDraft[] = [];
  for (const [index, item] of coerced.entries()) {
    const draft = draftFromTodoItem(item);
    if (draft) drafts.push(draft);
    else if (options?.strict && item && typeof item === "object") {
      throw new TodoListInputError(
        `todos[${index}] has no content — every item is { content, status } (id? kind?)`
      );
    }
  }
  const mode = resolveTodoWriteMode(previous, drafts, coerceTodoMergeFlag(options?.merge));
  if (mode === "merge") return mergeTodoLists(previous, drafts);
  return assignTodoIds(previous, drafts);
}
