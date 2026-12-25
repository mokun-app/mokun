/**
 * Resume-turn and document-attachment helpers extracted from AgentController.
 * Pure functions (no controller state) — safe to unit test and reuse.
 */

import path from "node:path";

import type { AgentState, StoreDocumentAttachment } from "../store/agent-store.js";
import type { ImageAttachment } from "../../image/types.js";
import type { DocumentKind, DocumentUnit } from "../../tools/document/types.js";
import { filterTodosForActiveEpoch } from "../presentation/todo-obligation-scope.js";
import { userAuthoredText } from "../provenance/user-authored-text.js";

export interface DocumentAttachmentContext extends StoreDocumentAttachment {
  text: string;
  /** Citation label for the current submit (`A1`, …). */
  sourceLabel?: string;
  kind?: DocumentKind;
  units?: DocumentUnit[];
  visionCapable?: boolean;
  truncated?: boolean;
}

export function toStoreDocumentAttachment(doc: DocumentAttachmentContext): StoreDocumentAttachment {
  return {
    id: doc.id,
    filename: doc.filename,
    chars: doc.chars ?? doc.text.length,
    ...(doc.originalPath ? { originalPath: doc.originalPath } : {}),
    ...(doc.sourceBytes ? { sourceBytes: doc.sourceBytes } : {}),
    ...(doc.kind ? { kind: doc.kind } : {}),
    ...(doc.sourceHash ? { sourceHash: doc.sourceHash } : {}),
    ...(doc.detectedMediaType ? { detectedMediaType: doc.detectedMediaType } : {}),
    ...(doc.extractionOutcome ? { extractionOutcome: doc.extractionOutcome } : {}),
    ...(doc.truncated !== undefined ? { truncated: doc.truncated } : {}),
    ...(doc.units ? { unitCount: doc.units.length } : {}),
    ...(doc.error ? { error: doc.error } : {}),
    ...(doc.limitation ? { limitation: doc.limitation } : {}),
    ...(doc.reference ? { reference: doc.reference } : {})
  };
}

/**
 * The model-facing text of a submit with attachments and no words: the files'
 * names in a bracketed marker, so no sentence is spoken in the user's name in
 * a language they did not choose.
 */
export function attachmentOnlyText(
  imageAttachments: ImageAttachment[],
  documentAttachments: DocumentAttachmentContext[]
): string {
  const names = [
    ...documentAttachments.map((doc) => doc.filename),
    ...imageAttachments.map((image) => path.basename(image.originalPath))
  ];
  return names.length > 0 ? `[attached: ${names.join(", ")}]` : "";
}

/** The user's own latest message — a session's message is not "the user" in a resume prompt. */
export function lastUserTextForResume(state: AgentState): string {
  for (let i = state.messages.length - 1; i >= 0; i -= 1) {
    const message = state.messages[i]!;
    const authored = userAuthoredText(message)?.trim();
    if (authored) return authored;
  }
  return "";
}

export function formatOpenTodosForResume(state: AgentState): string {
  const scoped = filterTodosForActiveEpoch(state.todos, state.activeTodoObligationEpochId);
  const openTodos = scoped.filter((todo) => todo.status !== "completed");
  if (openTodos.length === 0) return "";
  return openTodos
    .slice(0, 8)
    .map((todo) => {
      const marker = todo.status === "in_progress" ? "in_progress" : "pending";
      return `- ${marker}: ${todo.content}`;
    })
    .join("\n");
}

export function buildResumePrompt(state: AgentState): string {
  const lastUserText = lastUserTextForResume(state);
  const openTodos = formatOpenTodosForResume(state);
  return [
    "Continue the task from exactly where you left off.",
    lastUserText ? `Latest user message:\n${lastUserText}` : undefined,
    openTodos ? `Current open todos:\n${openTodos}` : undefined,
    "If the next step requires a tool, call it now instead of saying you will call it. For web/research tasks, use the available web tools directly."
  ]
    .filter((part): part is string => Boolean(part))
    .join("\n\n");
}
