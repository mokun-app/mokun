import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../../fuzz-config.js";

import { htmlToText, parseMail } from "./email-mime.js";
import { parseMsg } from "./email-msg.js";
import { emlxMessage, splitMbox } from "./email.js";

const HEADER_NAMES = ["From", "To", "Cc", "Subject", "Date", "Content-Type", "MIME-Version"];
const MIME_FRAGMENTS = [
  "multipart/mixed; boundary=XB",
  "multipart/alternative; boundary=XB",
  "text/plain; charset=utf-8",
  "text/html; charset=iso-8859-1",
  "message/rfc822",
  "application/octet-stream; name=a.bin",
  "=?UTF-8?B?4pyT?=",
  "=?bogus?Q?=ZZ?=",
  "Alice <alice@example.test>",
  '"Group": a@example.test, b@example.test;',
  "<<<>>>",
  ""
];

const headerLine = fc.tuple(
  fc.constantFrom(...HEADER_NAMES),
  fc.oneof(fc.constantFrom(...MIME_FRAGMENTS), fc.string({ maxLength: 40 }))
);

/** A message with random headers and a body that may hold multipart delimiters. */
const message = fc
  .tuple(
    fc.array(headerLine, { maxLength: 8 }),
    fc.array(
      fc.oneof(
        fc.constantFrom(
          "--XB\r\n",
          "--XB--\r\n",
          "Content-Type: text/html\r\n\r\n",
          "=\r\n",
          "=ZZ"
        ),
        fc.string({ maxLength: 30 })
      ),
      { maxLength: 20 }
    )
  )
  .map(([headers, body]) =>
    Buffer.from(`${headers.map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n${body.join("")}`)
  );

const rawBytes = fc.uint8Array({ maxLength: 600 }).map((bytes) => Buffer.from(bytes));

/** @provenance contract MAX_ATTACHMENTS_PER_MESSAGE in email-mime.ts */
const ATTACHMENT_LIMIT = 20;
/** @provenance contract MAX_MBOX_MESSAGES in email.ts */
const MBOX_LIMIT = 2_000;

describe("mail reading properties", () => {
  it("parseMail never throws and always returns the full shape", async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(message, rawBytes), async (raw) => {
        const mail = await parseMail(raw);
        for (const field of [mail.from, mail.to, mail.cc, mail.date, mail.subject, mail.text]) {
          expect(typeof field).toBe("string");
        }
        expect(mail.attachments.length).toBeLessThanOrEqual(ATTACHMENT_LIMIT);
      }),
      fuzzParams(120)
    );
  });

  it("caps the attachment count of a message that carries more", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 60 }), async (count) => {
        const parts = Array.from(
          { length: count },
          (_, i) =>
            `--B\r\nContent-Type: application/octet-stream; name=f${i}.bin\r\nContent-Disposition: attachment; filename=f${i}.bin\r\n\r\npayload ${i}\r\n`
        );
        const raw = Buffer.from(
          `Subject: many\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n${parts.join("")}--B--\r\n`
        );
        const mail = await parseMail(raw);
        expect(mail.attachments.length).toBe(Math.min(count, ATTACHMENT_LIMIT));
      }),
      fuzzParams(25, 60)
    );
  });

  it("splitMbox, emlxMessage and htmlToText never throw on any bytes", () => {
    fc.assert(
      fc.property(fc.oneof(message, rawBytes), fc.string({ maxLength: 200 }), (raw, html) => {
        const { messages } = splitMbox(raw);
        expect(messages.length).toBeLessThanOrEqual(MBOX_LIMIT);
        expect(Buffer.isBuffer(emlxMessage(raw))).toBe(true);
        expect(typeof htmlToText(html)).toBe("string");
      }),
      fuzzParams(200)
    );
  });

  it("splitMbox keeps the message limit however many From lines arrive", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_600 }), (count) => {
        const raw = Buffer.from(
          Array.from(
            { length: count },
            (_, i) => `From a@example.test Mon\nSubject: ${i}\n\nbody\n`
          ).join("")
        );
        const { messages, truncated } = splitMbox(raw);
        expect(messages.length).toBe(Math.min(count, MBOX_LIMIT));
        expect(truncated).toBe(count > MBOX_LIMIT);
      }),
      fuzzParams(12, 40)
    );
  });

  it("parseMsg refuses non-Outlook bytes with its own error", async () => {
    await fc.assert(
      fc.asyncProperty(rawBytes, async (raw) => {
        fc.pre(raw.length < 4 || raw.readUInt32BE(0) !== 0xd0cf11e0);
        await expect(parseMsg(raw)).rejects.toThrow(/not an Outlook message/);
      }),
      fuzzParams(60)
    );
  });

  // A directory chain that loops back on itself: whether msgreader detects the cycle or loops
  // until the worker deadline kills it, the message degrades to a note.
  it("parseMsg returns on a compound file with a cyclic sector chain", async () => {
    const header = Buffer.alloc(512);
    Buffer.from("d0cf11e0a1b11ae1", "hex").copy(header, 0);
    header.writeUInt16LE(0x3e, 0x18);
    header.writeUInt16LE(3, 0x1a);
    header.writeUInt16LE(0xfffe, 0x1c);
    header.writeUInt16LE(9, 0x1e);
    header.writeUInt16LE(6, 0x20);
    header.writeUInt32LE(1, 0x2c);
    header.writeUInt32LE(1, 0x30);
    header.writeUInt32LE(0xfffffffe, 0x38);
    header.writeUInt32LE(0, 0x4c);
    const started = Date.now();
    const mail = await parseMsg(Buffer.concat([header, Buffer.alloc(1024)]), 1_500);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(mail.text).toMatch(/could not be read/);
    expect(mail.attachments).toEqual([]);
  });
});
