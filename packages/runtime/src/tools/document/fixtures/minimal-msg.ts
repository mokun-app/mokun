/**
 * Minimal Outlook .msg writer for fixtures: a CFB file with the MAPI string
 * streams the reader uses (subject, body, sender, recipients, attachments),
 * written by msgreader's own CFB burner. Deterministic bytes, no binaries
 * committed.
 */

import { burn } from "@kenjiuno/msgreader/lib/Burner.js";

export interface MsgFixture {
  subject: string;
  body: string;
  senderName?: string;
  senderEmail?: string;
  recipients?: Array<{ name: string; email: string }>;
  attachments?: Array<{ name: string; bytes: Buffer }>;
}

interface Entry {
  name: string;
  type: number;
  length: number;
  children?: number[];
  binaryProvider?: () => ArrayLike<number>;
}

const STORAGE = 1;
const STREAM = 2;
const ROOT = 5; // @provenance external MS-CFB directory entry type: root storage

const utf16 = (text: string) => Array.from(Buffer.from(text, "utf16le"));
const hex8 = (n: number) => n.toString(16).toUpperCase().padStart(8, "0");

export function buildMinimalMsg(spec: MsgFixture): Buffer {
  const entries: Entry[] = [];
  const add = (entry: Entry) => entries.push(entry) - 1;
  const stream = (name: string, data: number[]) =>
    add({ name, type: STREAM, length: data.length, binaryProvider: () => data });
  const storage = (name: string) => add({ name, type: STORAGE, length: 0, children: [] });
  const root = add({ name: "Root Entry", type: ROOT, length: 0, children: [] });
  const top = entries[root]!.children!;
  top.push(stream("__properties_version1.0", new Array<number>(32).fill(0)));
  top.push(stream("__substg1.0_0037001F", utf16(spec.subject)));
  top.push(stream("__substg1.0_1000001F", utf16(spec.body)));
  if (spec.senderName) top.push(stream("__substg1.0_0C1A001F", utf16(spec.senderName)));
  if (spec.senderEmail) top.push(stream("__substg1.0_0C1F001F", utf16(spec.senderEmail)));
  for (const [i, recipient] of (spec.recipients ?? []).entries()) {
    const dir = storage(`__recip_version1.0_#${hex8(i)}`);
    top.push(dir);
    entries[dir]!.children!.push(
      stream("__properties_version1.0", new Array<number>(8).fill(0)),
      stream("__substg1.0_3001001F", utf16(recipient.name)),
      stream("__substg1.0_39FE001F", utf16(recipient.email))
    );
  }
  for (const [i, attachment] of (spec.attachments ?? []).entries()) {
    const dir = storage(`__attach_version1.0_#${hex8(i)}`);
    top.push(dir);
    const data = Array.from(attachment.bytes);
    entries[dir]!.children!.push(
      stream("__properties_version1.0", new Array<number>(8).fill(0)),
      stream("__substg1.0_3707001F", utf16(attachment.name)),
      stream("__substg1.0_37010102", data)
    );
  }
  return Buffer.from(burn(entries as Parameters<typeof burn>[0]));
}
