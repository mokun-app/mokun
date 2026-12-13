import { describe, expect, it } from "vitest";
import { withTextLanguage } from "./pptx-ops.js";

describe("withTextLanguage", () => {
  it("marks a new run with the language of its text, never a fixed locale", () => {
    expect(withTextLanguage("<a:rPr/>", "本報告書は認証フローの改善について説明します")).toBe(
      '<a:rPr lang="ja"/>'
    );
    expect(
      withTextLanguage(
        '<a:rPr lang="de-DE" b="1"/>',
        "Le rapport décrit les améliorations pour les clients"
      )
    ).toBe('<a:rPr lang="fr" b="1"/>');
  });

  it("keeps the run's own language when the text gives no evidence", () => {
    expect(withTextLanguage('<a:rPr lang="en-US"/>', "Q3 2026")).toBe('<a:rPr lang="en-US"/>');
    expect(withTextLanguage("<a:rPr/>", "42")).toBe("<a:rPr/>");
  });
});
