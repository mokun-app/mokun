import { describe, expect, it } from "vitest";
import { UI_CATALOG_LOCALES } from "../ui-locales.js";
import { UI_CATALOGS, type UiCatalog } from "./index.js";

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

function flatten(catalog: UiCatalog, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(catalog)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [inner, text] of flatten(value, path)) out.set(inner, text);
  }
  return out;
}

/** Plain keys, and plural bases with the categories each catalog must carry. */
function expectedKeys(locale: string): string[] {
  const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  const bases = new Set<string>();
  const plain: string[] = [];
  for (const key of flatten(UI_CATALOGS.en).keys()) {
    if (PLURAL_SUFFIX.test(key)) bases.add(key.replace(PLURAL_SUFFIX, ""));
    else plain.push(key);
  }
  return [...plain, ...[...bases].flatMap((base) => categories.map((c) => `${base}_${c}`))].sort();
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*(\w+)\s*(?:,[^}]*)?\}\}/g)].map((m) => m[1]!).sort();
}

describe("UI catalogs", () => {
  it.each(UI_CATALOG_LOCALES)("%s carries exactly the base keys (plurals per CLDR)", (locale) => {
    expect([...flatten(UI_CATALOGS[locale]).keys()].sort()).toEqual(expectedKeys(locale));
  });

  it.each(UI_CATALOG_LOCALES)("%s keeps every placeholder of the base text", (locale) => {
    const base = flatten(UI_CATALOGS.en);
    for (const [key, text] of flatten(UI_CATALOGS[locale])) {
      const baseKey = base.has(key) ? key : `${key.replace(PLURAL_SUFFIX, "")}_other`;
      expect(placeholders(text), `${locale} ${key}`).toEqual(placeholders(base.get(baseKey) ?? ""));
      expect(text.trim(), `${locale} ${key}`).not.toBe("");
    }
  });
});
