/**
 * The one admission limits table for user attachments (all kinds, all clients).
 *
 * Admission limits bound what the user can hand the runtime. They are not the
 * provider delivery budget — how many pixels / tokens reach a model per request
 * is decided per turn from the live model profile (`ImageBudgetPolicy`,
 * `resolveDisclosureBudgets`), never here.
 */

const MiB = 1024 * 1024;

export const ATTACHMENT_LIMITS = {
  /** Largest single source file (matches the document + image ingestion caps). */
  maxFileBytes: 64 * MiB,
  /**
   * Largest decoded inline (base64) payload. The action endpoint caps request
   * bodies at 50 MB; base64 inflates by 4/3, so 36 MiB decoded is the ceiling
   * that still fits with JSON framing.
   */
  maxInlineBytes: 36 * MiB,
  /** Attachments that may wait un-sent in one session (all clients combined). */
  maxPendingPerSession: 32,
  /** Attachments one message may carry. */
  maxPerMessage: 20,
  /** Durable bytes one session may store (deduplicated by content hash). */
  maxSessionStoredBytes: 512 * MiB
} as const;

export type AttachmentLimitCode =
  | "attachment_too_large"
  | "attachment_inline_too_large"
  | "attachment_pending_limit"
  | "attachment_message_limit"
  | "attachment_session_budget"
  | "attachment_empty"
  | "attachment_not_regular_file"
  | "attachment_missing"
  | "attachment_session_changed"
  | "attachment_unavailable";

/** Structured admission failure — clients render `message`, harness logic reads `code`. */
export class AttachmentAdmissionError extends Error {
  constructor(
    readonly code: AttachmentLimitCode,
    message: string
  ) {
    super(message);
    this.name = "AttachmentAdmissionError";
  }
}

export function formatAttachmentBytes(bytes: number): string {
  if (bytes >= MiB) return `${Math.round((bytes / MiB) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
