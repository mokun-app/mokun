import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { LOCALIZED_ACTION_METHODS } from "../../ipc/localized-state.js";
import {
  BASE_DISPLAY_LOCALE,
  DISPLAY_LOCALES,
  resolveDisplayLocale,
  UI_LOCALE_HEADER
} from "./display-locale.js";

const CONTRACT = JSON.parse(
  readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../../../contracts/ui-locale.json"
    ),
    "utf8"
  )
) as {
  header: string;
  baseLocale: string;
  locales: string[];
  echoField: string;
  localizedActionMethods: string[];
};

describe("display locale", () => {
  it("resolves a client's UI language to a catalog language", () => {
    expect(resolveDisplayLocale("de")).toBe("de");
    expect(resolveDisplayLocale("de-DE")).toBe("de");
    expect(resolveDisplayLocale("de_AT")).toBe("de");
    expect(resolveDisplayLocale(["de-CH"])).toBe("de");
    expect(resolveDisplayLocale("es-419")).toBe("es");
    expect(resolveDisplayLocale("fr-CA")).toBe("fr");
    expect(resolveDisplayLocale("ja-JP")).toBe("ja");
  });

  it("reads Simplified Chinese as zh-Hans and Traditional as the base", () => {
    for (const tag of [
      "zh-Hans",
      "zh-CN",
      "zh-SG",
      "zh",
      "zh_Hans_CN",
      "zh-Hans-HK",
      "zh-Hans-MO",
      "zh-Hans-TW"
    ]) {
      expect(resolveDisplayLocale(tag), tag).toBe("zh-Hans");
    }
    for (const tag of ["zh-Hant", "zh-TW", "zh-HK", "zh-MO", "zh-Hant-TW", "zh-Hant-CN"]) {
      expect(resolveDisplayLocale(tag), tag).toBe(BASE_DISPLAY_LOCALE);
    }
  });

  it("falls back to the base for absent, malformed or uncatalogued languages", () => {
    for (const raw of [undefined, "", "  ", "german", "de DE", 42, "ko-KR", "pt-BR"]) {
      expect(resolveDisplayLocale(raw), String(raw)).toBe(BASE_DISPLAY_LOCALE);
    }
  });

  it("matches contracts/ui-locale.json", () => {
    expect(CONTRACT.header.toLowerCase()).toBe(UI_LOCALE_HEADER);
    expect(CONTRACT.baseLocale).toBe(BASE_DISPLAY_LOCALE);
    expect(CONTRACT.locales).toEqual([...DISPLAY_LOCALES]);
    expect(CONTRACT.echoField).toBe("uiLocale");
    expect(CONTRACT.localizedActionMethods).toEqual([...LOCALIZED_ACTION_METHODS]);
  });
});
