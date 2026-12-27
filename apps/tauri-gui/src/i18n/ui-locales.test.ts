import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BASE_UI_LOCALE,
  UI_CATALOG_LOCALES,
  UI_LANGUAGE_STORAGE_KEY,
  formattingLocale,
  launchLanguages,
  preferredLanguages,
  readUiLanguageChoice,
  resolveUiLocale,
  uiLanguageEndonym,
  writeUiLanguageChoice
} from "./ui-locales.js";

describe("UI_CATALOG_LOCALES", () => {
  it("lists exactly the languages of the UI locale contract", () => {
    const contract = JSON.parse(
      readFileSync(new URL("../../../../contracts/ui-locale.json", import.meta.url), "utf8")
    ) as { baseLocale: string; locales: string[] };
    expect([...UI_CATALOG_LOCALES].sort()).toEqual([...contract.locales].sort());
    expect(BASE_UI_LOCALE).toBe(contract.baseLocale);
  });
});

describe("resolveUiLocale", () => {
  const all = UI_CATALOG_LOCALES;

  it("takes the first preferred language a shipped catalog serves", () => {
    expect(resolveUiLocale(["it-IT", "fr-CA", "de"], all)).toBe("fr");
    expect(resolveUiLocale(["de_AT"], all)).toBe("de");
    expect(resolveUiLocale(["ja-JP"], all)).toBe("ja");
  });

  it("matches a scripted catalog only by its script", () => {
    expect(resolveUiLocale(["zh-CN"], all)).toBe("zh-Hans");
    expect(resolveUiLocale(["zh"], all)).toBe("zh-Hans");
    expect(resolveUiLocale(["zh-Hans-SG"], all)).toBe("zh-Hans");
    expect(resolveUiLocale(["zh-TW"], all)).toBe("en");
    expect(resolveUiLocale(["zh-Hant", "es-MX"], all)).toBe("es");
  });

  it("falls back to English for unshipped, unknown or malformed languages", () => {
    expect(resolveUiLocale(["de-DE"], ["en"])).toBe("en");
    expect(resolveUiLocale(["pt-BR"], all)).toBe("en");
    expect(resolveUiLocale(["not a tag", ""], all)).toBe("en");
    expect(resolveUiLocale([], all)).toBe("en");
  });

  it("reads navigator.languages, else navigator.language", () => {
    expect(preferredLanguages({ languages: ["de-DE", "en"], language: "de-DE" })).toEqual([
      "de-DE",
      "en"
    ]);
    expect(preferredLanguages({ languages: [], language: "fr" })).toEqual(["fr"]);
    expect(preferredLanguages({})).toEqual([]);
  });
});

describe("formattingLocale", () => {
  it("keeps the region of the user's own tag when it is in the UI language", () => {
    expect(formattingLocale("de", ["en-US", "de_CH"])).toBe("de-CH");
    expect(formattingLocale("en", ["en-GB"])).toBe("en-GB");
    expect(formattingLocale("zh-Hans", ["zh-TW", "zh-CN"])).toBe("zh-CN");
  });

  it("falls back to the UI language when no preferred tag is in it", () => {
    expect(formattingLocale("de", ["en-US"])).toBe("de");
    expect(formattingLocale("fr", [])).toBe("fr");
    expect(formattingLocale("ja", ["not a tag"])).toBe("ja");
  });
});

describe("UI language choice", () => {
  function memoryStorage(): Storage {
    const values = new Map<string, string>();
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
      removeItem: (key) => void values.delete(key),
      clear: () => values.clear(),
      key: () => null,
      get length() {
        return values.size;
      }
    };
  }

  it("round-trips a pick and clears it for system", () => {
    const storage = memoryStorage();
    expect(readUiLanguageChoice(storage)).toBe("system");
    writeUiLanguageChoice("fr", storage);
    expect(readUiLanguageChoice(storage)).toBe("fr");
    writeUiLanguageChoice("system", storage);
    expect(storage.getItem(UI_LANGUAGE_STORAGE_KEY)).toBe(null);
  });

  it("reads an unknown or unshipped pick as system", () => {
    const storage = memoryStorage();
    storage.setItem(UI_LANGUAGE_STORAGE_KEY, "pt-BR");
    expect(readUiLanguageChoice(storage)).toBe("system");
    storage.setItem(UI_LANGUAGE_STORAGE_KEY, "de");
    expect(readUiLanguageChoice(storage, ["en"])).toBe("system");
    expect(readUiLanguageChoice(null)).toBe("system");
  });

  it("puts the pick ahead of the system order", () => {
    expect(resolveUiLocale(launchLanguages("ja", ["de-DE"]), UI_CATALOG_LOCALES)).toBe("ja");
    expect(resolveUiLocale(launchLanguages("system", ["de-DE"]), UI_CATALOG_LOCALES)).toBe("de");
  });

  it("names each language in itself", () => {
    expect(uiLanguageEndonym("de")).toBe("Deutsch");
    expect(uiLanguageEndonym("fr")).toBe("Français");
    expect(uiLanguageEndonym("ja")).toBe("日本語");
    for (const locale of UI_CATALOG_LOCALES) expect(uiLanguageEndonym(locale)).not.toBe(locale);
  });
});
