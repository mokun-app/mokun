import { describe, expect, it } from "vitest";
import {
  fieldsFromForm,
  formFromDraft,
  readEmailDraft,
  reconcileEmailDraft,
  sameFields,
  splitRecipients
} from "./email-draft.js";

const draft = {
  to: ["legal@example.com"],
  cc: [],
  bcc: [],
  subject: "Need assessment",
  body: "Hello,\n\nPlease review.",
  mailtoUrl: "mailto:legal@example.com?subject=Need%20assessment"
};

describe("readEmailDraft", () => {
  it("decodes the runtime shape and drops blank addresses", () => {
    expect(
      readEmailDraft({ ...draft, to: [" legal@example.com ", "", 3], editedAt: 1700 })
    ).toEqual({ ...draft, editedAt: 1700 });
  });

  it("tolerates missing fields and rejects non-records", () => {
    expect(readEmailDraft({})).toEqual({
      to: [],
      cc: [],
      bcc: [],
      subject: "",
      body: "",
      mailtoUrl: ""
    });
    expect(readEmailDraft("x")).toBeUndefined();
    expect(readEmailDraft(null)).toBeUndefined();
  });
});

describe("splitRecipients", () => {
  it("splits on comma and semicolon, trims and drops empties", () => {
    expect(splitRecipients(" a@example.com ,b@example.com;; c@example.com ,")).toEqual([
      "a@example.com",
      "b@example.com",
      "c@example.com"
    ]);
    expect(splitRecipients("  ")).toEqual([]);
  });

  it("keeps a quoted display name with a comma in one address", () => {
    expect(splitRecipients('"Doe, Jane" <jane@example.com>, bob@example.com')).toEqual([
      '"Doe, Jane" <jane@example.com>',
      "bob@example.com"
    ]);
  });
});

describe("form conversion", () => {
  it("round-trips through the text rows", () => {
    const form = formFromDraft({ ...draft, to: ["a@example.com", "b@example.com"] });
    expect(form.to).toBe("a@example.com, b@example.com");
    expect(fieldsFromForm(form).to).toEqual(["a@example.com", "b@example.com"]);
  });

  it("compares fields, not row spacing", () => {
    const a = formFromDraft(draft);
    expect(sameFields({ ...a, to: "legal@example.com," }, a)).toBe(true);
    expect(sameFields({ ...a, subject: "Other" }, a)).toBe(false);
  });
});

describe("reconcileEmailDraft", () => {
  const seeded = formFromDraft(draft);
  const upsert = formFromDraft({ ...draft, subject: "Rewritten by another client" });

  it("re-seeds while the local copy has no unsaved edits", () => {
    const next = reconcileEmailDraft({ form: seeded, base: seeded }, upsert);
    expect(next.form).toBe(upsert);
    expect(next.base).toBe(upsert);
  });

  it("keeps in-progress typing", () => {
    const typing = { ...seeded, body: "Hello, I am still typing" };
    const sync = { form: typing, base: seeded };
    expect(reconcileEmailDraft(sync, upsert)).toBe(sync);
  });

  it("settles the base when the upsert confirms what was typed", () => {
    const typing = { ...seeded, to: "legal@example.com,", body: "Edited" };
    const confirmed = formFromDraft({ ...draft, body: "Edited" });
    const next = reconcileEmailDraft({ form: typing, base: seeded }, confirmed);
    expect(next.form).toBe(typing);
    expect(next.base).toBe(typing);
  });
});
