import { describe, expect, it } from "vitest";
import {
  cleanModelTitle,
  deriveSessionTitle,
  isPresentationTitleStub,
  resolvePersistedSessionTitle,
  sessionTitleIsDerived
} from "./session-title.js";

describe("session titles", () => {
  it("derives short first-line titles and repairs presentation stubs", () => {
    expect(deriveSessionTitle("Tell me about dinosaurs\nwith details")).toBe(
      "Tell me about dinosaurs"
    );
    expect(isPresentationTitleStub("Thinking")).toBe(true);
    expect(isPresentationTitleStub("Answer")).toBe(true);
    expect(
      resolvePersistedSessionTitle({
        existingTitle: "Thinking",
        messages: [{ role: "user", text: "Please create a jump and run browser game" }]
      })
    ).toBe("Please create a jump and run browser game");
    expect(
      resolvePersistedSessionTitle({
        existingTitle: "My renamed chat",
        messages: [{ role: "user", text: "ignored once renamed" }]
      })
    ).toBe("My renamed chat");
  });
});

describe("derived title cut", () => {
  it("never splits a grapheme at the budget", () => {
    const title = deriveSessionTitle(`${"a".repeat(50)}👩‍💻👩‍💻 rest of the line`) ?? "";
    expect(title.endsWith("…")).toBe(true);
    expect(title).not.toMatch(/‍…$/u);
    expect([...new Intl.Segmenter().segment(title.slice(0, -1))].at(-1)?.segment).not.toBe("‍");
  });

  it("counts dense scripts by their weight, not by code units", () => {
    const title =
      deriveSessionTitle("東京で週末に行ける静かな美術館と喫茶店を三つずつ教えてください") ?? "";
    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThan(25);
  });
});

describe("model titles", () => {
  it("keeps only the title from a decorated reply", () => {
    expect(cleanModelTitle("**Fix the login redirect loop.**")).toBe("Fix the login redirect loop");
    expect(cleanModelTitle("„Urlaubsplanung für Lissabon.“\n\nextra")).toBe(
      "Urlaubsplanung für Lissabon"
    );
    expect(cleanModelTitle("# Pricing page (draft)")).toBe("Pricing page (draft)");
    expect(cleanModelTitle("「週末の美術館めぐり」")).toBe("週末の美術館めぐり");
    expect(cleanModelTitle("\n  \n")).toBeUndefined();
    expect(cleanModelTitle("Thinking")).toBeUndefined();
  });

  it("treats only the first-line title as derived", () => {
    const messages = [
      { role: "user", text: "Can you help me plan a trip to Lisbon in May with kids" },
      { role: "assistant", text: "Sure." }
    ];
    expect(sessionTitleIsDerived(undefined, messages)).toBe(true);
    expect(sessionTitleIsDerived(deriveSessionTitle(messages[0]!.text), messages)).toBe(true);
    expect(sessionTitleIsDerived("Answer", messages)).toBe(true);
    expect(sessionTitleIsDerived("Lisbon family trip", messages)).toBe(false);
  });
});

describe("deriveSessionTitle quotes", () => {
  it("strips wrapping quotes and handles a 100 KB quote run", () => {
    expect(deriveSessionTitle(`"Fix the build"`)).toBe("Fix the build");
    expect(deriveSessionTitle(`a${'"'.repeat(100_000)}a`)).toBeDefined();
  });
});
