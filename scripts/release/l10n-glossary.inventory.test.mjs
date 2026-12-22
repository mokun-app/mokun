/**
 * Every UI language follows its glossary on every client. Each catalog locale
 * of `contracts/ui-locale.json` has `contracts/l10n-glossary/<locale>.json`
 * (register, style, terms, checks), and no translated string of the Android
 * XML catalogs, Mac/iOS String Catalogs, Tauri sections, browser extension or
 * runtime display tables trips one of its checks. A new language starts by
 * writing its glossary (docs/Localization.md).
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  REPO_ROOT,
  catalogStrings,
  glossaryLocales,
  glossaryViolations,
  neverInUiHits,
  neverInUiViolations,
  readConcepts,
  readGlossary,
  readNeverInUi
} from "./l10n-catalog-strings.mjs";

const LOCALES = glossaryLocales();

describe("l10n glossary", () => {
  it.each(LOCALES)("%s has a complete glossary", (locale) => {
    expect(existsSync(path.join(REPO_ROOT, "contracts/l10n-glossary", `${locale}.json`))).toBe(
      true
    );
    const glossary = readGlossary(locale);
    expect(glossary.locale).toBe(locale);
    expect(glossary.register.length).toBeGreaterThan(0);
    expect(glossary.style.length).toBeGreaterThan(0);
    expect(glossary.terms.length).toBeGreaterThan(0);
    const ids = glossary.checks.map((check) => check.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const check of glossary.checks) {
      expect(() => new RegExp(check.pattern, check.flags ?? ""), check.id).not.toThrow();
      expect(check.fix, check.id).toBeTruthy();
    }
  });

  it.each(LOCALES)("%s translates every product concept of terms.json", (locale) => {
    const concepts = readConcepts().map((concept) => concept.id);
    const covered = readGlossary(locale).terms.flatMap((term) => term.id ?? []);
    expect([...new Set(covered)].sort()).toEqual([...concepts].sort());
  });

  it.each(LOCALES)("%s strings are found on every surface", (locale) => {
    const surfaces = new Set(catalogStrings(locale).map((entry) => entry.surface));
    expect([...surfaces].sort()).toEqual(["android", "apple", "extension", "runtime", "tauri"]);
  });

  it.each(LOCALES)("%s catalogs pass the glossary checks", (locale) => {
    const found = glossaryViolations(locale).map(
      (v) => `${v.check} [${v.surface}] ${v.where}: ${JSON.stringify(v.text)} → ${v.fix}`
    );
    expect(found).toEqual([]);
  });
});

describe("never-in-UI words", () => {
  const words = readNeverInUi();
  const hit = (text) => neverInUiHits([{ surface: "apple", where: "fixture", text }], words);

  it("name the plain wording that replaces each word", () => {
    expect(words.length).toBeGreaterThan(0);
    for (const entry of words) {
      expect(() => new RegExp(entry.word, "iu"), entry.word).not.toThrow();
      expect(entry.use, entry.word).toBeTruthy();
    }
  });

  it("are found whole, in any case, and not inside other words or file names", () => {
    expect(hit("Hand off…")).toHaveLength(1);
    expect(hit("The hand-off could not be prepared.")).toHaveLength(1);
    expect(hit("HANDOFF is done")).toHaveLength(1);
    expect(hit("Provenance of this page")).toHaveLength(1);
    expect(hit("Design drift")).toHaveLength(1);
    expect(hit("The delta since last time")).toHaveLength(1);
    expect(hit("Mokun puts the designs and a HANDOFF.md into it.")).toEqual([]);
    expect(hit("Handed over to the team; shift to the left")).toEqual([]);
    expect(hit("Drifting is not a word we use for “adrift”")).toHaveLength(1);
  });

  it("keep words with real UI uses out of the list", () => {
    for (const legitimate of ["repo", "token", "merge", "commit"]) {
      expect(hit(`Choose a ${legitimate}`), legitimate).toEqual([]);
    }
  });

  it("appear in no client's English strings", () => {
    const found = neverInUiViolations().map(
      (v) => `${v.word} [${v.surface}] ${v.where}: ${JSON.stringify(v.text)} → ${v.fix}`
    );
    expect(found).toEqual([]);
  });
});
