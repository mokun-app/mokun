import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildMailtoUrl,
  emailDraftFromArgs,
  emailDraftToolPresentationFields,
  normalizeEmailDraftFields
} from "./email-draft.js";

const empty = { to: [], cc: [], bcc: [], subject: "", body: "" };

const recipientCases = JSON.parse(
  readFileSync(new URL("../../../../../contracts/email-recipients.json", import.meta.url), "utf8")
) as { cases: Array<{ name: string; input: string; parts: string[] }> };

describe("recipient rows (contracts/email-recipients.json)", () => {
  it.each(recipientCases.cases)("splits: $name", ({ input, parts }) => {
    expect(normalizeEmailDraftFields({ to: input }).to).toEqual(parts);
  });
});

describe("buildMailtoUrl", () => {
  it("is a bare mailto: when every field is empty", () => {
    expect(buildMailtoUrl(empty)).toBe("mailto:");
  });

  it("encodes umlauts and emoji as UTF-8 and spaces as %20", () => {
    const url = buildMailtoUrl({
      ...empty,
      to: ["a@example.com"],
      subject: "Einschätzung zum Bedarf 🙂"
    });
    expect(url).toBe(
      "mailto:a@example.com?subject=Einsch%C3%A4tzung%20zum%20Bedarf%20%F0%9F%99%82"
    );
    expect(url).not.toContain("+");
  });

  it("turns newlines into CRLF", () => {
    expect(buildMailtoUrl({ ...empty, body: "Hallo,\n\nBis bald" })).toBe(
      "mailto:?body=Hallo%2C%0D%0A%0D%0ABis%20bald"
    );
  });

  it("encodes the characters that would break the query", () => {
    const url = buildMailtoUrl({ ...empty, subject: "a&b?c#d=e", body: "x=1&y=(2)*!'" });
    expect(url).toBe("mailto:?subject=a%26b%3Fc%23d%3De&body=x%3D1%26y%3D%282%29%2A%21%27");
  });

  it("joins recipients with a literal comma and keeps @ literal", () => {
    expect(buildMailtoUrl({ ...empty, to: ["a@example.com", "Bo <b@example.org>"] })).toBe(
      "mailto:a@example.com,Bo%20%3Cb@example.org%3E"
    );
  });

  it("omits empty cc/bcc and keeps the hfield order cc, bcc, subject, body", () => {
    expect(buildMailtoUrl({ ...empty, to: ["a@example.com"], body: "b", subject: "s" })).toBe(
      "mailto:a@example.com?subject=s&body=b"
    );
    expect(
      buildMailtoUrl({
        to: ["a@example.com"],
        cc: ["c@example.com", "d@example.com"],
        bcc: ["e@example.com"],
        subject: "s",
        body: "b"
      })
    ).toBe(
      "mailto:a@example.com?cc=c@example.com,d@example.com&bcc=e@example.com&subject=s&body=b"
    );
  });

  it("survives a lone surrogate", () => {
    expect(buildMailtoUrl({ ...empty, subject: "a\uD800b" })).toBe("mailto:?subject=a%EF%BF%BDb");
  });
});

describe("normalizeEmailDraftFields", () => {
  it("accepts arrays, stringified arrays and separated strings", () => {
    expect(normalizeEmailDraftFields({ to: [" a@example.com ", "", "b@example.org"] }).to).toEqual([
      "a@example.com",
      "b@example.org"
    ]);
    expect(normalizeEmailDraftFields({ to: '["a@example.com","b@example.org"]' }).to).toEqual([
      "a@example.com",
      "b@example.org"
    ]);
    expect(normalizeEmailDraftFields({ cc: "a@example.com; b@example.org" }).cc).toEqual([
      "a@example.com",
      "b@example.org"
    ]);
    expect(normalizeEmailDraftFields({ bcc: "a@example.com, ,b@example.org," }).bcc).toEqual([
      "a@example.com",
      "b@example.org"
    ]);
  });

  it("keeps a display name with a comma as one recipient", () => {
    const named = '"Doe, Jane" <jane@example.com>';
    expect(normalizeEmailDraftFields({ to: [named] }).to).toEqual([named]);
    expect(normalizeEmailDraftFields({ to: `${named}; Max <max@example.org>` }).to).toEqual([
      named,
      "Max <max@example.org>"
    ]);
  });

  it("ignores non-text recipients, keeps the body's newlines and flattens the subject", () => {
    const fields = normalizeEmailDraftFields({
      to: 5,
      subject: "Hi\nthere\r\n you",
      body: "a\r\nb\rc\n\nd"
    });
    expect(fields.to).toEqual([]);
    expect(fields.subject).toBe("Hi there you");
    expect(fields.body).toBe("a\nb\nc\n\nd");
  });

  it("caps field sizes without splitting a grapheme", () => {
    const fields = normalizeEmailDraftFields({
      subject: "🙂".repeat(2000),
      to: Array.from({ length: 500 }, (_, i) => `u${i}@example.com`)
    });
    expect(fields.to).toHaveLength(100);
    expect(Array.from(fields.subject).every((char) => char === "🙂")).toBe(true);
    expect(fields.subject.length).toBeLessThanOrEqual(998);
  });
});

describe("emailDraftFromArgs", () => {
  it("builds the presentation with the mailto URL", () => {
    expect(
      emailDraftFromArgs({ to: "legal@example.com", subject: "Frage", body: "Hallo\nWelt" })
    ).toEqual({
      to: ["legal@example.com"],
      cc: [],
      bcc: [],
      subject: "Frage",
      body: "Hallo\nWelt",
      mailtoUrl: "mailto:legal@example.com?subject=Frage&body=Hallo%0D%0AWelt"
    });
  });

  it("hands the mail client a plain-text body while the draft keeps the Markdown source", () => {
    const body =
      "## Angebot\n\nHallo **Frau Beispiel**,\n\n* Preis: `480 €`\n* Details: [Preisliste](https://example.com/p)\n\nBeste Grüße";
    const draft = emailDraftFromArgs({ to: "kunde@example.com", subject: "Angebot", body });
    expect(draft?.body).toBe(body);
    const url = draft?.mailtoUrl ?? "";
    const mailBody = decodeURIComponent(url.slice(url.indexOf("body=") + 5));
    expect(mailBody).toBe(
      "Angebot\r\n\r\nHallo Frau Beispiel,\r\n\r\n- Preis: 480 €\r\n- Details: Preisliste (https://example.com/p)\r\n\r\nBeste Grüße"
    );
    expect(mailBody).not.toMatch(/[*`#]|\]\(/u);
  });

  it("returns undefined without a subject and a body", () => {
    expect(emailDraftFromArgs({ to: "a@example.com", body: "  \n " })).toBeUndefined();
    expect(emailDraftFromArgs({})).toBeUndefined();
    expect(emailDraftFromArgs({ body: "x" })).toBeDefined();
  });

  it("only adds fields for draft_email", () => {
    expect(emailDraftToolPresentationFields("mark_chapter", { body: "x" })).toEqual({});
    expect(emailDraftToolPresentationFields("draft_email", { body: "x" }).emailDraft?.body).toBe(
      "x"
    );
    expect(emailDraftToolPresentationFields("draft_email", {})).toEqual({});
  });
});
