import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { generateCoworkCorpus, type CoworkCorpus } from "../fixtures/cowork-corpus.js";
import { extractDocumentArtifact } from "../extract-artifact.js";
import { parseRefAnchor } from "../../../utils/document-ref.js";
import { readDocumentWindow } from "../read-window.js";
import { htmlToText, parseMail, readEmailUnits, splitMbox } from "./email.js";

let corpus: CoworkCorpus;
let dir: string;

/** A German mail: encoded headers, quoted-printable HTML only, an xlsx attachment. */
async function offerMail(): Promise<string> {
  const xlsx = (await readFile(corpus.files.xlsx)).toString("base64").replace(/(.{76})/g, "$1\r\n");
  return [
    "From: =?UTF-8?Q?J=C3=BCrgen_M=C3=BCller?= <jm@example.com>",
    "To: team@example.com",
    "Subject: =?UTF-8?B?QW5nZWJvdCBMaXplbnplbiAyMDI2?=",
    "Date: Tue, 30 Sep 2025 09:15:00 +0200",
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="outer"',
    "",
    "--outer",
    'Content-Type: text/html; charset="utf-8"',
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "<p>Hallo Team,</p><p>die Lizenzkosten steigen auf 13.800 =E2=82=AC.<br>Gr=C3=BC=C3=9Fe</p>",
    "--outer",
    "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Transfer-Encoding: base64",
    "Content-Disposition: attachment; filename*=UTF-8''Lizenz%C3%BCbersicht.xlsx",
    "",
    xlsx,
    "--outer--",
    ""
  ].join("\r\n");
}

beforeAll(async () => {
  dir = await makeTempDir("mokun-mail-");
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-mail-corpus-"));
}, 60_000);

const crlf = (text: string) => Buffer.from(text.replace(/\n/g, "\r\n"), "latin1");
const b64 = (text: string | Buffer) => Buffer.from(text).toString("base64");

describe("MIME parsing", () => {
  it("decodes encoded subjects and people in several charsets", async () => {
    const mail = await parseMail(
      crlf(
        `From: =?UTF-8?B?${b64("Jürgen Müller")}?= <jm@example.com>\nTo: a@example.org, "Doe, Jane" <jane@example.org>\nSubject: =?ISO-8859-1?Q?Gr=FC=DFe_aus_K=F6ln?=\nDate: Tue, 30 Sep 2025 09:15:00 +0200\n\nhi\n`
      )
    );
    expect(mail.from).toBe("Jürgen Müller <jm@example.com>");
    expect(mail.to).toBe('a@example.org, "Doe, Jane" <jane@example.org>');
    expect(mail.subject).toBe("Grüße aus Köln");
    expect(mail.date).toBe("Tue, 30 Sep 2025 09:15:00 +0200");
    const sjis = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
    expect((await parseMail(crlf(`Subject: =?Shift_JIS?B?${b64(sjis)}?=\n\nx\n`))).subject).toBe(
      "日本語"
    );
    const koi = Buffer.from([0xf0, 0xd2, 0xc9, 0xd7, 0xc5, 0xd4]);
    expect((await parseMail(crlf(`Subject: =?KOI8-R?B?${b64(koi)}?=\n\nx\n`))).subject).toBe(
      "Привет"
    );
    const split = crlf("Subject: =?UTF-8?Q?J=C3=BCrgen?=\n =?UTF-8?Q?_M=C3=BCller?=\n\nx\n");
    expect((await parseMail(split)).subject).toBe("Jürgen Müller");
  });

  it("reads html-only, quoted-printable and non-UTF-8 bodies", async () => {
    const html = await parseMail(
      crlf(
        "Subject: h\nContent-Type: text/html; charset=utf-8\n\n<html><head><style>p{}</style></head><body><p>Hallo &amp; willkommen</p><ul><li>eins</li></ul></body></html>\n"
      )
    );
    expect(html.text).toBe("Hallo & willkommen\n• eins");
    const qp = await parseMail(
      crlf(
        "Subject: x\nContent-Type: text/plain; charset=iso-8859-1\nContent-Transfer-Encoding: quoted-printable\n\nPreis: 12=2C50 =E4\n"
      )
    );
    expect(qp.text).toBe("Preis: 12,50 ä");
    const latin = await parseMail(
      Buffer.concat([
        crlf("Subject: l\nContent-Type: text/plain; charset=iso-8859-1\n\n"),
        Buffer.from("Größe ä ö ü ß\n", "latin1")
      ])
    );
    expect(latin.text).toBe("Größe ä ö ü ß");
    const unlabeled = await parseMail(
      Buffer.concat([crlf("Subject: n\n\n"), Buffer.from("Grüße\n", "latin1")])
    );
    expect(unlabeled.text).toBe("Grüße");
  });

  it("takes the plain alternative and lists attachments with decoded names", async () => {
    const name = `=?UTF-8?B?${b64("Übersicht Q3.pdf")}?=`;
    const mail = await parseMail(
      crlf(
        `Subject: n\nContent-Type: multipart/mixed; boundary=m\n\n--m\nContent-Type: multipart/alternative; boundary=a\n\n--a\nContent-Type: text/plain\n\nPlain version\n--a\nContent-Type: text/html\n\n<p>Html version</p>\n--a--\n--m\nContent-Type: application/pdf; name="${name}"\nContent-Disposition: attachment; filename="${name}"\nContent-Transfer-Encoding: base64\n\n${b64("PDF")}\n--m\nContent-Type: image/png\nContent-ID: <logo>\nContent-Disposition: inline\nContent-Transfer-Encoding: base64\n\n${b64("PNG")}\n--m\nContent-Type: message/rfc822\n\nSubject: inner\n\ninner body\n--m--\n`
      )
    );
    expect(mail.text).toBe("Plain version");
    expect(mail.attachments.map((a) => `${a.filename}|${a.contentType}`)).toEqual([
      "Übersicht Q3.pdf|application/pdf",
      "attachment.png|image/png",
      "attached-message.eml|message/rfc822"
    ]);
  });

  it("degrades instead of throwing on hostile mail", async () => {
    const noBoundary = crlf("Subject: mb\nContent-Type: multipart/mixed\n\nbody text\n");
    expect((await parseMail(noBoundary)).text).toBe("body text");
    const bogus = await parseMail(
      crlf(
        `Subject: =?x-nonexistent?B?${b64("Hallo")}?=\nContent-Type: text/plain; charset=x-bogus\n\nHallo Welt\n`
      )
    );
    expect([bogus.subject, bogus.text]).toEqual(["Hallo", "Hallo Welt"]);

    let deep = "Subject: deep\r\n";
    for (let i = 0; i < 400; i++)
      deep += `Content-Type: multipart/mixed; boundary=b${i}\r\n\r\n--b${i}\r\n`;
    const nested = await parseMail(Buffer.from(deep));
    expect(nested.subject).toBe("deep");
    expect(nested.text).toContain("could not be read in full");

    let many =
      "Subject: many\r\nContent-Type: multipart/mixed; boundary=m\r\n\r\n--m\r\nContent-Type: text/plain\r\n\r\nthe body\r\n";
    for (let i = 0; i < 3000; i++)
      many += `--m\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename=f${i}.pdf\r\n\r\nd${i}\r\n`;
    const crowded = await parseMail(Buffer.from(`${many}--m--\r\n`));
    expect(crowded.text).toBe("the body");
    expect(crowded.attachments).toHaveLength(20);

    const huge = await parseMail(Buffer.from(`Subject: big\r\n\r\n${"x".repeat(3_000_000)}`));
    expect(huge.text.length).toBeLessThan(2_100_000);

    await expect(parseMail(Buffer.alloc(0))).resolves.toMatchObject({ attachments: [] });
    await expect(parseMail(Buffer.from([0, 255, 13, 10, 13, 10, 7, 200]))).resolves.toBeDefined();
  });

  it("renders html as text", () => {
    expect(htmlToText("<p>A &amp; B</p><ul><li>eins</li></ul>")).toBe("A & B\n• eins");
    expect(htmlToText("<header>Hi</header><script>x()</script >there")).toBe("Hithere");
    // `&amp;lt;` is the text `&lt;`, and an impossible code point is no reason to lose the mail.
    expect(htmlToText("&amp;lt;b&amp;gt; &#99999999;")).toBe("&lt;b&gt; &#99999999;");
  });

  it("splits an mbox and unescapes >From lines", async () => {
    const box = Buffer.from(
      "From a@x Mon Jan  1 00:00:00 2026\nSubject: A\n\nerste\n>From here\n\nFrom b@x Mon Jan  1 00:00:00 2026\nSubject: B\n\nzweite\n",
      "latin1"
    );
    const { messages } = splitMbox(box);
    const parsed = await Promise.all(messages.map((m) => parseMail(m)));
    expect(parsed.map((m) => m.subject)).toEqual(["A", "B"]);
    expect(parsed[0]!.text).toContain("From here");
  });
});

describe("attachment caps", () => {
  const withAttachments = (count: number) => {
    let mail =
      "Subject: many\r\nContent-Type: multipart/mixed; boundary=m\r\n\r\n--m\r\nContent-Type: text/plain\r\n\r\nthe body\r\n";
    for (let i = 0; i < count; i++)
      mail += `--m\r\nContent-Type: text/plain; name=f${i}.txt\r\nContent-Disposition: attachment; filename=f${i}.txt\r\n\r\ndata ${i}\r\n`;
    return `${mail}--m--\r\n`;
  };
  const stub = async () => ({ ok: true, text: "read" });

  it("says how many attachments of a message and of a file were left out", async () => {
    const file = path.join(dir, "crowded.mbox");
    const message = `From a@example.com Mon Jan  1 00:00:00 2026\r\n${withAttachments(23)}`;
    await writeFile(file, message.repeat(4));
    const { units, limitation } = await readEmailUnits(file, stub);
    const messages = units.filter((u) => /^msg=\d+$/.test(u.ref ?? ""));
    expect(messages[0]!.text).toContain("3 more attachment(s)");
    // 60 attachments are read across the file: the fourth message gets none.
    expect(messages[3]!.text).toContain("not read: only the first 60");
    expect(messages[3]!.text).not.toContain("ref msg=4&att=1");
    expect(units.filter((u) => u.ref?.includes("&att="))).toHaveLength(60);
    expect(limitation).toEqual({
      code: "attachments_capped",
      message: "32 attachment(s) were not read."
    });
  });
});

describe("email files through the document plane", () => {
  it("reads an .eml with its attachment as addressed units", async () => {
    const file = path.join(dir, "Angebot.eml");
    await writeFile(file, await offerMail());
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.kind).toBe("email");
    expect(artifact.units.map((u) => u.ref)).toEqual(["msg=1", "msg=1&att=1"]);
    const message = artifact.units[0]!;
    expect(message.title).toBe("Angebot Lizenzen 2026");
    expect(message.text).toContain("From: Jürgen Müller <jm@example.com>");
    expect(message.text).toContain("die Lizenzkosten steigen auf 13.800 €.");
    expect(message.text).toContain("[attachment 1: Lizenzübersicht.xlsx");
    expect(artifact.units[1]!.text).toContain("Lizenzkosten");
    const window = readDocumentWindow(artifact, {
      file: "Angebot.eml",
      anchor: parseRefAnchor("msg=1&att=1")
    });
    expect(window).toContain("Lizenzkosten");
    expect(window).not.toContain("Hallo Team");
  });

  it("reads Apple Mail .emlx and a multi-message .mbox", async () => {
    const eml = Buffer.from(
      "Subject: Termin\r\nContent-Type: text/plain\r\n\r\nMorgen 10 Uhr.\r\n"
    );
    const emlx = path.join(dir, "12345.emlx");
    await writeFile(
      emlx,
      Buffer.concat([
        Buffer.from(`${eml.length}\n`),
        eml,
        Buffer.from('<?xml version="1.0"?><plist><dict/></plist>')
      ])
    );
    const a = await extractDocumentArtifact(emlx);
    expect(a.units[0]!.text).toContain("Morgen 10 Uhr.");
    expect(a.units[0]!.text).not.toContain("plist");

    const mbox = path.join(dir, "Archiv.mbox");
    await writeFile(
      mbox,
      `From x@y Mon Jan  1 00:00:00 2026\n${await offerMail()}\nFrom z@y Tue Jan  2 00:00:00 2026\nSubject: Zweite\n\nNur Text.\n`
    );
    const box = await extractDocumentArtifact(mbox);
    expect(box.units.map((u) => u.ref)).toEqual(["msg=1", "msg=1&att=1", "msg=2"]);
    expect(
      readDocumentWindow(box, { file: "Archiv.mbox", anchor: parseRefAnchor("msg=2") })
    ).toContain("Nur Text.");
  });
});

describe("Outlook .msg", () => {
  it("reads subject, people, body and attachments as the same units as a MIME mail", async () => {
    const { buildMinimalMsg } = await import("../fixtures/minimal-msg.js");
    const dir = await makeTempDir("mokun-msg-");
    const file = path.join(dir, "Angebot.msg");
    await writeFile(
      file,
      buildMinimalMsg({
        subject: "Angebot Wartung 2026",
        body: "Hallo Team,\nanbei das Angebot über 4.350 EUR.\nGruß Erika",
        senderName: "Erika Muster",
        senderEmail: "erika@example.com",
        recipients: [{ name: "Max Beispiel", email: "max@example.com" }],
        attachments: [{ name: "Notiz.txt", bytes: Buffer.from("Wartungsfenster: Samstag 22 Uhr") }]
      })
    );
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.kind).toBe("email");
    expect(artifact.units.map((u) => u.ref)).toEqual(["msg=1", "msg=1&att=1"]);
    const message = artifact.units[0]!.text;
    expect(message).toContain("Subject: Angebot Wartung 2026");
    expect(message).toContain("From: Erika Muster <erika@example.com>");
    expect(message).toContain("To: Max Beispiel <max@example.com>");
    expect(message).toContain("anbei das Angebot über 4.350 EUR.");
    expect(message).toContain("[attachment 1: Notiz.txt");
    expect(artifact.units[1]!.text).toContain("Wartungsfenster: Samstag 22 Uhr");
    expect(
      readDocumentWindow(artifact, { file: "Angebot.msg", anchor: parseRefAnchor("msg=1&att=1")! })
    ).toContain("Samstag 22 Uhr");
  }, 60_000);

  it("fails honestly on a file that is not an Outlook message", async () => {
    const dir = await makeTempDir("mokun-msg-bad-");
    const file = path.join(dir, "kaputt.msg");
    await writeFile(file, "this is not a compound file");
    const artifact = await extractDocumentArtifact(file);
    expect(["failed", "unavailable"]).toContain(artifact.extractionOutcome);
  }, 60_000);
});
