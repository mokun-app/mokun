/**
 * The Swift apps and the catalog tooling carry the languages of
 * `contracts/ui-locale.json`, no more and no fewer: `knownRegions` of both
 * Xcode projects, the languages of every String Catalog, and the locale
 * mappings of `l10n-catalog-strings.mjs`.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ANDROID_LOCALE_DIRS,
  EXTENSION_LOCALE_DIRS,
  LOCALE_ALIASES,
  REPO_ROOT,
  STRING_CATALOGS
} from "./l10n-catalog-strings.mjs";

const read = (file) => readFileSync(path.join(REPO_ROOT, file), "utf8");
const contract = JSON.parse(read("contracts/ui-locale.json"));
const LOCALES = [...contract.locales].sort();

const XCODE_PROJECTS = [
  "packages/swift-gui/Mokun.xcodeproj/project.pbxproj",
  "packages/ios-gui/MokunCompanion.xcodeproj/project.pbxproj"
];

/** `Base` is Xcode's region for language-neutral interface files, not a language. */
const XCODE_NON_LANGUAGE_REGIONS = new Set(["Base"]);

function knownRegionLanguages(project) {
  const list = /knownRegions = \(([^)]*)\);/.exec(project)?.[1] ?? "";
  return list
    .split(",")
    .map((region) => region.trim().replace(/^"(.*)"$/, "$1"))
    .filter((region) => region && !XCODE_NON_LANGUAGE_REGIONS.has(region))
    .sort();
}

/**
 * The source language counts as present: a key is its own English text, so a
 * catalog holds `en` entries only where English itself needs a variation.
 */
function catalogLanguages(catalog) {
  const languages = new Set([catalog.sourceLanguage]);
  for (const entry of Object.values(catalog.strings)) {
    for (const locale of Object.keys(entry.localizations ?? {})) languages.add(locale);
  }
  return [...languages].sort();
}

describe("UI languages of the Swift apps", () => {
  it.each(XCODE_PROJECTS)("%s knows exactly the contract's languages", (file) => {
    expect(knownRegionLanguages(read(file))).toEqual(LOCALES);
  });

  it.each(STRING_CATALOGS)("%s carries exactly the contract's languages", (file) => {
    const catalog = JSON.parse(read(file));
    expect(catalog.sourceLanguage).toBe(contract.baseLocale);
    expect(catalogLanguages(catalog)).toEqual(LOCALES);
  });

  it("reads a missing or an extra language out of a project and a catalog", () => {
    const project = 'knownRegions = (\n\ten,\n\tBase,\n\t"zh-Hans",\n\tpt,\n);';
    expect(knownRegionLanguages(project)).toEqual(["en", "pt", "zh-Hans"]);
    const catalog = {
      sourceLanguage: "en",
      strings: { Save: { localizations: { de: {} } }, Open: {} }
    };
    expect(catalogLanguages(catalog)).toEqual(["de", "en"]);
  });
});

describe("locale mappings of the catalog tooling", () => {
  it("name every contract language for Android and for runtime and Tauri table keys", () => {
    expect(Object.keys(ANDROID_LOCALE_DIRS).sort()).toEqual(LOCALES);
    expect(Object.keys(LOCALE_ALIASES).sort()).toEqual(LOCALES);
  });

  it("rename extension folders only for contract languages", () => {
    for (const locale of Object.keys(EXTENSION_LOCALE_DIRS)) expect(LOCALES).toContain(locale);
  });
});
