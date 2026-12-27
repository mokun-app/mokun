import { describe, expect, it } from "vitest";

import { htmlToText, parseMail } from "./email-mime.js";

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

  it("shows an entry without one clear mailbox as quoted text, not as an address", async () => {
    const from = async (value: string) =>
      (await parseMail(Buffer.from(`From: ${value}\r\nSubject: s\r\n\r\nhi\r\n`))).from;
    expect(await from("Boss <boss@bank.example\u00a0.other.example>")).toBe(
      '"Boss <boss@bank.example .other.example>"'
    );
    expect(await from("Ann <ann@example.com> <bob@example.org>")).toBe(
      '"Ann <ann@example.com> <bob@example.org>"'
    );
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
});
