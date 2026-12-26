/** Outlook `.msg`: msgreader in an isolated worker, mapped to the parsed mail shape. */

import { createRequire } from "node:module";

import { ParseIsolationError, runIsolatedParse } from "../isolated-parse.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import {
  htmlToText,
  MAX_ATTACHMENTS_PER_MESSAGE,
  type MailAttachment,
  type ParsedMail
} from "./email-mime.js";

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
    noteSuppressedError("email-msg.parse-msg", error, "best-effort");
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
