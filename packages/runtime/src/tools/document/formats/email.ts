/**
 * Email reader: `.eml`, Apple Mail `.emlx`, `.mbox` and Outlook `.msg`. MIME
 * (headers, RFC 2047 words, multipart, transfer encodings, charsets) is
 * `postal-mime`'s; this module owns the mbox / emlx framing, the size and
 * count bounds and the unit shape. One unit per message (`msg=N`) and one per
 * attachment (`msg=N&att=M`); attachments are read through the document plane
 * with bounded size and count.
 */

import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Address, Email } from "postal-mime";

import type { DocumentUnit } from "../types.js";
import { ParseIsolationError, runIsolatedParse } from "../isolated-parse.js";
import { decodeHtmlEntities, removeSpans, truncate } from "../../../utils/text-utils.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";

/** The MIME parser loads with the first mail read. */
async function postalMime() {
  return (await import("postal-mime")).default;
}

export const EMAIL_EXTENSIONS = ["eml", "emlx", "mbox", "msg"] as const;

const MAX_MBOX_MESSAGES = 2_000; // @provenance cap
const MAX_ATTACHMENTS_PER_MESSAGE = 20; // @provenance cap
const MAX_ATTACHMENTS_READ = 60; // @provenance cap
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // @provenance cap
const MAX_ATTACHMENT_TEXT_CHARS = 60_000; // @provenance cap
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

/** One address as `Name <addr>`; a group as `Group: member, member`. */
function formatAddress(address: Address): string {
  if (address.group) return `${address.name}: ${address.group.map(formatAddress).join(", ")}`;
  if (!address.name || address.name === address.address) return address.address;
  const name = /[",;<>@]/.test(address.name) ? JSON.stringify(address.name) : address.name;
  return `${name} <${address.address}>`;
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
    noteSuppressedError("email.parse", error, "best-effort");
    const note = `(message could not be read in full: ${unknownErrorMessage(error)})`;
    try {
      return { ...toParsedMail(await (await postalMime()).parse(headerBlock(raw))), text: note };
    } catch (headerError) {
      noteSuppressedError("email.parse-headers", headerError, "best-effort");
      return { from: "", to: "", cc: "", date: "", subject: "", text: note, attachments: [] };
    }
  }
}

/** Apple Mail `.emlx`: byte-count line, the message, then a plist. */
export function emlxMessage(raw: Buffer): Buffer {
  const nl = raw.indexOf(0x0a);
  const count = Number(raw.subarray(0, nl).toString("ascii").trim());
  return Number.isFinite(count) && count > 0
    ? raw.subarray(nl + 1, nl + 1 + count)
    : raw.subarray(nl + 1);
}

/** `.mbox`: messages start at a line beginning with `From ` (mboxrd `>From ` is unescaped). */
export function splitMbox(raw: Buffer): { messages: Buffer[]; truncated: boolean } {
  const text = raw.toString("latin1");
  const starts: number[] = [];
  const re = /(?:^|\n)From [^\n]*\n/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    starts.push(m.index + (m[0].startsWith("\n") ? 1 : 0));
    if (starts.length > MAX_MBOX_MESSAGES) break;
  }
  const truncated = starts.length > MAX_MBOX_MESSAGES;
  const bounded = starts.slice(0, MAX_MBOX_MESSAGES);
  const messages = bounded.map((start, i) => {
    const end =
      i + 1 < bounded.length
        ? bounded[i + 1]!
        : truncated
          ? starts[MAX_MBOX_MESSAGES]!
          : text.length;
    const chunk = text.slice(start, end);
    const body = chunk.slice(chunk.indexOf("\n") + 1).replace(/\n>(>*From )/g, "\n$1");
    return Buffer.from(body, "latin1");
  });
  return { messages, truncated };
}

/** What the msgreader worker hands back: plain fields, never the reader itself. */
interface MsgFields {
  subject?: string;
  senderName?: string;
  senderEmail?: string;
  senderSmtpAddress?: string;
  body?: string;
  bodyHtml?: string;
  html?: Uint8Array;
  messageDeliveryTime?: string;
  clientSubmitTime?: string;
  creationTime?: string;
  recipients?: Array<{
    name?: string;
    email?: string;
    smtpAddress?: string;
    recipType?: "to" | "cc" | "bcc";
  }>;
  attachments?: Array<{
    fileName?: string;
    name?: string;
    attachMimeTag?: string;
    innerMsgContent?: true;
  }>;
}
interface MsgWorkerResult {
  data: MsgFields;
  files: Array<{ index: number; fileName: string; content: Uint8Array }>;
}

/**
 * msgreader walks the compound file's sector chains synchronously, so it runs
 * in a worker the deadline can kill should a crafted file keep it busy (its
 * `default` export shape differs between ESM and CJS).
 */
const MSG_WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
try {
  const mod = require(workerData.module);
  const Reader = (mod.default && mod.default.default) || mod.default || mod;
  const raw = workerData.bytes;
  const reader = new Reader(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const d = reader.getFileData();
  const data = {
    subject: d.subject, senderName: d.senderName, senderEmail: d.senderEmail,
    senderSmtpAddress: d.senderSmtpAddress, body: d.body, bodyHtml: d.bodyHtml, html: d.html,
    messageDeliveryTime: d.messageDeliveryTime, clientSubmitTime: d.clientSubmitTime,
    creationTime: d.creationTime,
    recipients: (d.recipients || []).map(r => ({ name: r.name, email: r.email, smtpAddress: r.smtpAddress, recipType: r.recipType })),
    attachments: (d.attachments || []).map(a => ({ fileName: a.fileName, name: a.name, attachMimeTag: a.attachMimeTag, innerMsgContent: a.innerMsgContent }))
  };
  const files = [];
  for (let i = 0; i < data.attachments.length && files.length < workerData.maxFiles; i++) {
    try {
      const f = reader.getAttachment(i);
      files.push({ index: i, fileName: f.fileName, content: f.content });
    } catch (error) {
      files.push({ index: i, fileName: "", content: null });
    }
  }
  parentPort.postMessage({ ok: true, value: { data, files } });
} catch (error) {
  parentPort.postMessage({ ok: false, error: String(error && error.message || error) });
}
`;

/** Past this the file is treated as a parser hang; legitimate messages parse in well under a second. @provenance cap */
const MSG_PARSE_DEADLINE_MS = 30_000;

const require = createRequire(import.meta.url);

/** An Outlook .msg (CFB) as the same parsed shape as a MIME message; a parse that hangs or dies degrades to a note. */
export async function parseMsg(
  raw: Buffer,
  deadlineMs: number = MSG_PARSE_DEADLINE_MS
): Promise<ParsedMail> {
  // msgreader returns an empty message for any bytes — check the compound-file signature first.
  if (
    raw.length < 512 ||
    raw.readUInt32BE(0) !== 0xd0cf11e0 ||
    raw.readUInt32BE(4) !== 0xa1b11ae1
  ) {
    throw new Error(
      "not an Outlook message (no compound-file header) — the file may be damaged or renamed"
    );
  }
  let parsed: MsgWorkerResult;
  try {
    parsed = await runIsolatedParse<MsgWorkerResult>(
      MSG_WORKER_SOURCE,
      {
        module: require.resolve("@kenjiuno/msgreader"),
        bytes: new Uint8Array(raw),
        maxFiles: MAX_ATTACHMENTS_PER_MESSAGE
      },
      deadlineMs
    );
  } catch (error) {
    if (!(error instanceof ParseIsolationError)) throw error;
    noteSuppressedError("email.parse-msg", error, "best-effort");
    return {
      from: "",
      to: "",
      cc: "",
      date: "",
      subject: "",
      text: `(message could not be read: ${error.message})`,
      attachments: []
    };
  }
  const { data, files } = parsed;
  const person = (name?: string, email?: string) =>
    name && email && name !== email ? `${name} <${email}>` : name || email || "";
  const recipients = (type: "to" | "cc") =>
    (data.recipients ?? [])
      .filter((r) => (r.recipType ?? "to") === type)
      .map((r) => person(r.name, r.smtpAddress || r.email))
      .filter(Boolean)
      .join(", ");
  const html = data.bodyHtml ?? (data.html ? new TextDecoder().decode(data.html) : "");
  const attachments: MailAttachment[] = [];
  for (const [i, meta] of (data.attachments ?? []).entries()) {
    if (attachments.length >= MAX_ATTACHMENTS_PER_MESSAGE) break;
    const file = files.find((f) => f.index === i);
    if (!file?.content) {
      console.warn(`[document] .msg attachment ${i + 1} unreadable`);
      continue;
    }
    const name = file.fileName || meta.fileName || meta.name || `attachment-${i + 1}`;
    attachments.push({
      filename: meta.innerMsgContent && !/\.msg$/i.test(name) ? `${name}.msg` : name,
      contentType: meta.attachMimeTag ?? (meta.innerMsgContent ? "application/vnd.ms-outlook" : ""),
      bytes: Buffer.from(file.content)
    });
  }
  return {
    from: person(data.senderName, data.senderSmtpAddress || data.senderEmail),
    to: recipients("to"),
    cc: recipients("cc"),
    date: data.messageDeliveryTime ?? data.clientSubmitTime ?? data.creationTime ?? "",
    subject: data.subject ?? "",
    text: (data.body ?? "").trim() || htmlToText(html),
    attachments,
    unlistedAttachments: (data.attachments?.length ?? 0) - attachments.length
  };
}

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Read one attachment through the document plane (temp file, bounded). */
async function attachmentText(
  attachment: MailAttachment,
  extract: (file: string) => Promise<{ text: string; ok: boolean }>
): Promise<string | null> {
  if (attachment.bytes.length === 0 || attachment.bytes.length > MAX_ATTACHMENT_BYTES) return null;
  const dir = await mkdtemp(path.join(tmpdir(), "mokun-mail-att-"));
  try {
    const safe =
      path.basename(attachment.filename).replace(/[^\p{L}\p{N}._ -]/gu, "_") || "attachment.bin";
    const file = path.join(dir, safe);
    await writeFile(file, attachment.bytes);
    const result = await extract(file);
    return result.ok ? truncate(result.text, MAX_ATTACHMENT_TEXT_CHARS, "") : null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The unit of one message; only its first `readable` attachments get a ref. */
function messageUnit(mail: ParsedMail, msg: number, index: number, readable: number): DocumentUnit {
  const header = [
    mail.subject ? `Subject: ${mail.subject}` : "",
    mail.from ? `From: ${mail.from}` : "",
    mail.to ? `To: ${mail.to}` : "",
    mail.cc ? `Cc: ${mail.cc}` : "",
    mail.date ? `Date: ${mail.date}` : ""
  ].filter(Boolean);
  const listing = mail.attachments.map((a, i) => {
    const facts = `${a.filename} (${a.contentType || "unknown type"}, ${formatBytes(a.bytes.length)})`;
    const address =
      i < readable
        ? `ref msg=${msg}&att=${i + 1}`
        : `not read: only the first ${MAX_ATTACHMENTS_READ} attachments of a file are read`;
    return `[attachment ${i + 1}: ${facts} — ${address}]`;
  });
  if (mail.unlistedAttachments) {
    listing.push(
      `[${mail.unlistedAttachments} more attachment(s) of this message are not listed or read]`
    );
  }
  return {
    kind: "section",
    index,
    title: mail.subject || `Message ${msg}`,
    ref: `msg=${msg}`,
    text: [
      ...header,
      "",
      mail.text || "(no text body)",
      ...(listing.length ? ["", ...listing] : [])
    ].join("\n")
  };
}

/** Units for a mail file: one per message, one per attachment. */
export async function readEmailUnits(
  filePath: string,
  extract: (file: string) => Promise<{ text: string; ok: boolean }>
): Promise<{ units: DocumentUnit[]; limitation?: { code: string; message: string } }> {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const raw = await readFile(filePath);
  const { messages, truncated } =
    ext === "mbox"
      ? splitMbox(raw)
      : { messages: [ext === "emlx" ? emlxMessage(raw) : raw], truncated: false };
  const units: DocumentUnit[] = [];
  let attachmentsRead = 0;
  let index = 0;
  let unread = 0;
  for (const [m, message] of messages.entries()) {
    const mail = ext === "msg" ? await parseMsg(message) : await parseMail(message);
    const msg = m + 1;
    const readable = MAX_ATTACHMENTS_READ - attachmentsRead;
    units.push(messageUnit(mail, msg, ++index, readable));
    unread += (mail.unlistedAttachments ?? 0) + Math.max(0, mail.attachments.length - readable);
    for (const [a, attachment] of mail.attachments.entries()) {
      if (attachmentsRead >= MAX_ATTACHMENTS_READ) break;
      attachmentsRead += 1;
      const text = await attachmentText(attachment, extract);
      if (!text) continue;
      units.push({
        kind: "section",
        index: ++index,
        title: `Attachment: ${attachment.filename}`,
        ref: `msg=${msg}&att=${a + 1}`,
        text
      });
    }
  }
  const notes: string[] = [];
  if (truncated) {
    const size = (await stat(filePath)).size;
    notes.push(
      `Only the first ${MAX_MBOX_MESSAGES} messages of this mailbox (${formatBytes(size)}) were read.`
    );
  }
  if (unread) notes.push(`${unread} attachment(s) were not read.`);
  if (!notes.length) return { units };
  return {
    units,
    limitation: {
      code: truncated ? "mailbox_truncated" : "attachments_capped",
      message: notes.join(" ")
    }
  };
}
