import { describe, expect, it } from "vitest";
import { applyDocumentLanguage, localeDirection } from "./document-language.js";

describe("localeDirection", () => {
  it("reads the base direction of a language", () => {
    expect(localeDirection("ar")).toBe("rtl");
    expect(localeDirection("he-IL")).toBe("rtl");
    expect(localeDirection("fa")).toBe("rtl");
    expect(localeDirection("de")).toBe("ltr");
    expect(localeDirection("zh-Hans")).toBe("ltr");
  });

  it("is left to right for a tag that is not a language", () => {
    expect(localeDirection("not a tag")).toBe("ltr");
  });
});

describe("applyDocumentLanguage", () => {
  it("sets the language and direction of the document element", () => {
    const root = { lang: "en", dir: "" };
    applyDocumentLanguage(root, "ja");
    expect(root).toEqual({ lang: "ja", dir: "ltr" });
  });
});
