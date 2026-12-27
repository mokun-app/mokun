/**
 * Email draft projection — runtime owner
 * `packages/runtime/src/agent/presentation/email-draft.ts`: a `draft_email`
 * tool row carries `presentation.emailDraft`, drawn as an editable mail card.
 * The runtime normalizes the fields and builds `mailtoUrl` (single encoder);
 * this module decodes them and turns the editable text rows into the
 * `updateEmailDraft` payload.
 */

import { isRecord } from "./is-record.js";

export interface EmailDraftFields {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
}

export interface EmailDraftView extends EmailDraftFields {
  /** RFC 6068 URL for the saved fields. */
  mailtoUrl: string;
  /** ms epoch of the user's last saved edit. */
  editedAt?: number;
}

/** What the card edits: recipient rows stay text so a typed comma is not rewritten. */
export interface EmailDraftForm {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
}

export type EmailDraftFormField = keyof EmailDraftForm;

function readAddresses(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function readEmailDraft(value: unknown): EmailDraftView | undefined {
  if (!isRecord(value)) return undefined;
  const draft: EmailDraftView = {
    to: readAddresses(value.to),
    cc: readAddresses(value.cc),
    bcc: readAddresses(value.bcc),
    subject: typeof value.subject === "string" ? value.subject : "",
    body: typeof value.body === "string" ? value.body : "",
    mailtoUrl: typeof value.mailtoUrl === "string" ? value.mailtoUrl : ""
  };
  if (typeof value.editedAt === "number" && Number.isFinite(value.editedAt)) {
    draft.editedAt = value.editedAt;
  }
  return draft;
}

/**
 * The pieces of a row, cut at "," ";" and newlines outside quotes and angle
 * brackets; inside quotes a backslash takes the next character literally.
 * Null when the row ends with a quote still open.
 */
function cutRecipients(text: string, quotes: boolean): string[] | null {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  let escaped = false;
  let angle = false;
  for (const char of text) {
    if (escaped) escaped = false;
    else if (quoted && char === "\\") escaped = true;
    else if (quotes && char === '"') quoted = !quoted;
    else if (!quoted && char === "<") angle = true;
    else if (!quoted && char === ">") angle = false;
    const newline = char === "\n" || char === "\r";
    if (!quoted && (newline || (!angle && (char === "," || char === ";")))) {
      out.push(current);
      current = "";
      if (newline) angle = false;
    } else {
      current += char;
    }
  }
  out.push(current);
  return quoted ? null : out;
}

/**
 * Split a recipient row into addresses (`"Doe, Jane" <jane@example.com>` stays
 * one), trimmed, empties dropped. A quote that never closes counts as a plain
 * character.
 */
export function splitRecipients(text: string): string[] {
  const pieces = cutRecipients(text, true) ?? cutRecipients(text, false) ?? [];
  return pieces.map((part) => part.trim()).filter((part) => part.length > 0);
}

export function joinRecipients(addresses: readonly string[]): string {
  return addresses.join(", ");
}

export function formFromDraft(draft: EmailDraftFields): EmailDraftForm {
  return {
    to: joinRecipients(draft.to),
    cc: joinRecipients(draft.cc),
    bcc: joinRecipients(draft.bcc),
    subject: draft.subject,
    body: draft.body
  };
}

/** The `updateEmailDraft` payload for the current rows. */
export function fieldsFromForm(form: EmailDraftForm): EmailDraftFields {
  return {
    to: splitRecipients(form.to),
    cc: splitRecipients(form.cc),
    bcc: splitRecipients(form.bcc),
    subject: form.subject,
    body: form.body
  };
}

export function sameForm(a: EmailDraftForm, b: EmailDraftForm): boolean {
  return (
    a.to === b.to &&
    a.cc === b.cc &&
    a.bcc === b.bcc &&
    a.subject === b.subject &&
    a.body === b.body
  );
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

/** Whether two forms save the same fields (ignores how a recipient row is spaced). */
export function sameFields(a: EmailDraftForm, b: EmailDraftForm): boolean {
  const left = fieldsFromForm(a);
  const right = fieldsFromForm(b);
  return (
    sameList(left.to, right.to) &&
    sameList(left.cc, right.cc) &&
    sameList(left.bcc, right.bcc) &&
    left.subject === right.subject &&
    left.body === right.body
  );
}

export interface EmailDraftSync {
  form: EmailDraftForm;
  /** The form as last seeded from the runtime or saved to it. */
  base: EmailDraftForm;
}

/**
 * Fold a presentation upsert into the local copy. Local rows are replaced only
 * while they carry no unsaved edits; an upsert never clobbers typing.
 */
export function reconcileEmailDraft(
  sync: EmailDraftSync,
  incoming: EmailDraftForm
): EmailDraftSync {
  if (sameFields(sync.form, incoming)) return { form: sync.form, base: sync.form };
  if (sameForm(sync.form, sync.base)) return { form: incoming, base: incoming };
  return sync;
}
