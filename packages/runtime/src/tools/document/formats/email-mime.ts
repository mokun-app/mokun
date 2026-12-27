/**
 * One RFC 5322 / MIME message (via `postal-mime`) as text, people and
 * attachments: the parsed shape every mail reader of this folder returns.
 */

import type { Address, Email } from "postal-mime";

import { decodeHtmlEntities, removeSpans, truncate } from "../../../utils/text-utils.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";

/** The MIME parser loads with the first mail read. */
async function postalMime() {
  return (await import("postal-mime")).default;
}

export const MAX_ATTACHMENTS_PER_MESSAGE = 20; // @provenance cap
/** @provenance cap characters of one message body handed to the reader (a 60 MB body is a hostile body) */
const MAX_BODY_CHARS = 2_000_000;
/** @provenance cap header section scanned when a message must degrade to its headers */
const MAX_HEADER_SCAN_BYTES = 256 * 1024;

export interface MailAttachment {
  filename: string;
  contentType: string;
  bytes: Buffer;
}

export interface ParsedMail {
  from: string;
  to: string;
  cc: string;
  date: string;
  subject: string;
  text: string;
  attachments: MailAttachment[];
  /** Attachments the message has beyond the ones listed here. */
  unlistedAttachments?: number;
}

const INVISIBLE_ELEMENTS = ["script", "style", "head"].map(
  (name) => [new RegExp(`<${name}\\b`, "gi"), new RegExp(`</${name}\\b[^<>]*>`, "gi")] as const
);

/** The readable text of a mail's HTML body, which anyone can send: every pass is linear in its length. */
export function htmlToText(html: string): string {
  const visible = INVISIBLE_ELEMENTS.reduce(
    (text, [open, close]) => removeSpans(text, open, close),
    html
  );
  return decodeHtmlEntities(
    visible
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h\d|table|blockquote)>/gi, "\n")
      .replace(/<li\b[^<>]*>/gi, "• ")
      .replace(/<[^<>]+>/g, "")
  )
    .replace(/(?<![ \t])[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * One address as `Name <addr>`; a group as `Group: member, member`. An entry
 * whose mailbox readers would disagree on has no address: its text stands
 * alone, quoted, so it does not read as a sender's address.
 */
function formatAddress(address: Address): string {
  if (address.group) return `${address.name}: ${address.group.map(formatAddress).join(", ")}`;
  if (!address.name || address.name === address.address) return address.address ?? "";
  const name = /[",;<>@]/.test(address.name) ? JSON.stringify(address.name) : address.name;
  return address.address ? `${name} <${address.address}>` : name;
}

function formatAddresses(addresses: Address[] | Address | undefined): string {
  if (!addresses) return "";
  return (Array.isArray(addresses) ? addresses : [addresses])
    .map(formatAddress)
    .filter(Boolean)
    .join(", ");
}

function toParsedMail(email: Email): ParsedMail {
  const date = email.headers.find((h) => h.key === "date")?.value ?? "";
  return {
    from: formatAddresses(email.from),
    to: formatAddresses(email.to),
    cc: formatAddresses(email.cc),
    date: date.trim(),
    subject: (email.subject ?? "").trim(),
    text: truncate((email.text ?? "").trim() || htmlToText(email.html ?? ""), MAX_BODY_CHARS),
    attachments: email.attachments.slice(0, MAX_ATTACHMENTS_PER_MESSAGE).map((a) => ({
      filename:
        a.filename ||
        (a.mimeType === "message/rfc822"
          ? "attached-message.eml"
          : `attachment.${a.mimeType.split("/")[1] || "bin"}`),
      contentType: a.mimeType,
      bytes: Buffer.from(a.content as ArrayBuffer)
    })),
    unlistedAttachments: Math.max(0, email.attachments.length - MAX_ATTACHMENTS_PER_MESSAGE)
  };
}

/** The header block alone: what a message with a hostile body still says about itself. */
function headerBlock(raw: Buffer): Buffer {
  const m = /\r?\n\r?\n/.exec(raw.toString("latin1", 0, MAX_HEADER_SCAN_BYTES));
  return m ? raw.subarray(0, m.index) : raw.subarray(0, MAX_HEADER_SCAN_BYTES);
}

/**
 * RFC 5322 / MIME message → text, people and attachments. A message the parser
 * refuses (nesting, part or header limits) degrades to its headers; this never throws.
 */
export async function parseMail(raw: Buffer): Promise<ParsedMail> {
  try {
    // message/rfc822 parts stay attachments so a forwarded mail is read as its own unit.
    return toParsedMail(await (await postalMime()).parse(raw, { rfc822Attachments: true }));
  } catch (error) {
    noteSuppressedError("email-mime.parse", error, "best-effort");
    const note = `(message could not be read in full: ${unknownErrorMessage(error)})`;
    try {
      return { ...toParsedMail(await (await postalMime()).parse(headerBlock(raw))), text: note };
    } catch (headerError) {
      noteSuppressedError("email-mime.parse-headers", headerError, "best-effort");
      return { from: "", to: "", cc: "", date: "", subject: "", text: note, attachments: [] };
    }
  }
}
