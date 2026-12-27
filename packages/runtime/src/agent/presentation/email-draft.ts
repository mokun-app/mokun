/**
 * E-mail draft card (`draft_email`). The model declares the mail through the
 * tool call; the runtime owns the one normalizer and the one `mailto:` encoder
 * (RFC 6068), so clients only edit fields and open the URL they are handed.
 * The draft lives on the tool row's presentation; what the user changes there
 * reaches the model through `context-epoch/sources/email-drafts.ts`.
 */

import { markdownToPlainText } from "../../utils/markdown-plain-text.js";
import { truncate } from "../../utils/text-utils.js";
import { encodeUriValue } from "../../utils/uri-encode.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { EmailDraftPresentation } from "../../contracts/presentation-cards.js";
import type { EmailDraftFields } from "../../contracts/presentation-cards.js";

/** @provenance contract */
const SUBJECT_MAX = 998;
/** Characters of a body a mail client still opens from a `mailto:` URL.
 * @provenance cap */
const BODY_MAX = 32_000;
/** One address incl. display name (RFC 5321 path limit 256 plus a short name).
 * @provenance contract */
const ADDRESS_MAX = 320;
/** @provenance cap */
const RECIPIENTS_MAX = 100;

/**
 * Parts end at `,` `;` outside quotes and `<…>` (`"Doe, Jane" <jane@example.org>` is one) and at
 * a newline outside quotes; inside quotes a backslash takes the next character literally.
 * Null when `quotes` are honoured and one is left open.
 */
function splitOutsideQuotes(text: string, quotes: boolean): string[] | null {
  const parts: string[] = [];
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
    const separates = !quoted && (char === "\n" || (!angle && (char === "," || char === ";")));
    if (separates) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return quoted ? null : parts;
}

/** A quote that never closes is read as a plain character, so it cannot swallow the row. */
function splitList(text: string): string[] {
  return splitOutsideQuotes(text, true) ?? splitOutsideQuotes(text, false) ?? [];
}

function recipientParts(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(recipientParts);
  if (typeof value !== "string") return [];
  const text = value.trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.flatMap(recipientParts);
    } catch (error) {
      noteSuppressedError("email-draft.recipientParts", error, "probe");
    }
  }
  return splitList(text);
}

/** Recipients from an array, a JSON-stringified array or a `,` / `;` separated string. */
function normalizeRecipients(value: unknown): string[] {
  return recipientParts(value)
    .map((part) => truncate(part.trim(), ADDRESS_MAX, ""))
    .filter((part) => part !== "")
    .slice(0, RECIPIENTS_MAX);
}

function lineBreaksToLf(text: string): string {
  return text.replace(/\r\n?/gu, "\n");
}

/** Shared by the tool arguments and the user's edit (`updateEmailDraft`). */
export function normalizeEmailDraftFields(input: Record<string, unknown>): EmailDraftFields {
  const subject = typeof input.subject === "string" ? input.subject : "";
  const body = typeof input.body === "string" ? input.body : "";
  return {
    to: normalizeRecipients(input.to),
    cc: normalizeRecipients(input.cc),
    bcc: normalizeRecipients(input.bcc),
    subject: truncate(
      lineBreaksToLf(subject)
        .replace(/\s*\n\s*/gu, " ")
        .trim(),
      SUBJECT_MAX,
      ""
    ),
    body: truncate(lineBreaksToLf(body), BODY_MAX, "")
  };
}

function encodeAddressList(addresses: readonly string[]): string {
  return addresses.map((address) => encodeUriValue(address).replace(/%40/gu, "@")).join(",");
}

/** A `mailto:` carries plain text only, so the body is the Markdown source's plain-text projection. */
export function buildMailtoUrl(fields: EmailDraftFields): string {
  const plainBody = truncate(markdownToPlainText(fields.body), BODY_MAX, "");
  const hfields: Array<[string, string]> = [
    ["cc", encodeAddressList(fields.cc)],
    ["bcc", encodeAddressList(fields.bcc)],
    ["subject", encodeUriValue(fields.subject)],
    ["body", encodeUriValue(plainBody.replace(/\n/gu, "\r\n"))]
  ];
  const query = hfields
    .filter(([, value]) => value !== "")
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  return `mailto:${encodeAddressList(fields.to)}${query ? `?${query}` : ""}`;
}

export function buildEmailDraftPresentation(
  fields: EmailDraftFields,
  editedAt?: number
): EmailDraftPresentation {
  return {
    ...fields,
    mailtoUrl: buildMailtoUrl(fields),
    ...(editedAt !== undefined ? { editedAt } : {})
  };
}

/** Undefined when the call carries neither a subject nor a body worth a card. */
export function emailDraftFromArgs(
  args: Record<string, unknown>
): EmailDraftPresentation | undefined {
  const fields = normalizeEmailDraftFields(args);
  if (fields.subject === "" && fields.body.trim() === "") return undefined;
  return buildEmailDraftPresentation(fields);
}

/** Presentation fields `draft_email` adds to its step (empty for every other tool). */
export function emailDraftToolPresentationFields(
  toolName: string,
  args: Record<string, unknown>
): { emailDraft?: EmailDraftPresentation } {
  if (toolName !== "draft_email") return {};
  const emailDraft = emailDraftFromArgs(args);
  return emailDraft ? { emailDraft } : {};
}

export type { EmailDraftPresentation };

export type { EmailDraftFields };
