/**
 * Email reader: `.eml`, Apple Mail `.emlx`, `.mbox` and Outlook `.msg`. MIME
 * (headers, RFC 2047 words, multipart, transfer encodings, charsets) is
 * `postal-mime`'s; this module owns the mbox / emlx framing, the size and
 * count bounds and the unit shape. One unit per message (`msg=N`) and one per
 * attachment (`msg=N&att=M`); attachments are read through the document plane
 * with bounded size and count.
 */

import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { DocumentUnit } from "../types.js";
import { truncate } from "../../../utils/text-utils.js";
import { parseMail, type MailAttachment, type ParsedMail } from "./email-mime.js";
import { parseMsg } from "./email-msg.js";

export const EMAIL_EXTENSIONS = ["eml", "emlx", "mbox", "msg"] as const;

const MAX_MBOX_MESSAGES = 2_000; // @provenance cap
const MAX_ATTACHMENTS_READ = 60; // @provenance cap
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // @provenance cap
const MAX_ATTACHMENT_TEXT_CHARS = 60_000; // @provenance cap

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
