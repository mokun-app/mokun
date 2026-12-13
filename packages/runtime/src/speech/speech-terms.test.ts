import { describe, expect, it } from "vitest";
import { speechTermsFor } from "../agent/presentation/display-catalog/speech-terms.js";
import { DISPLAY_LOCALES } from "../agent/presentation/display-locale.js";
import { SPEECH_TERMS_VERSION, speechTermsAccepted, speechTermsWire } from "./speech-terms.js";

describe("speech terms", () => {
  it("carries every restriction of the licence's Attachment A (a–m) in every UI language", () => {
    const english = speechTermsFor("en");
    expect(english.restrictions).toHaveLength(13);
    for (const locale of DISPLAY_LOCALES) {
      const table = speechTermsFor(locale);
      expect(table.restrictions, locale).toHaveLength(english.restrictions.length);
      expect(table.title, locale).not.toBe("");
      expect(table.closing, locale).not.toBe("");
    }
    expect(english.closing).toContain("English text is authoritative");
  });

  it("is accepted only for the version it asks for", () => {
    expect(speechTermsAccepted({})).toBe(false);
    expect(speechTermsAccepted({ speechTermsAcceptedVersion: SPEECH_TERMS_VERSION - 1 })).toBe(
      false
    );
    expect(speechTermsAccepted({ speechTermsAcceptedVersion: SPEECH_TERMS_VERSION })).toBe(true);
  });

  it("renders plain text with one list line per restriction", () => {
    const wire = speechTermsWire({ speechTermsAcceptedVersion: SPEECH_TERMS_VERSION }, "ja");
    expect(wire).toMatchObject({ version: SPEECH_TERMS_VERSION, accepted: true, locale: "ja" });
    expect(wire.text.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(13);
  });
});
