import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { checkWorkingTree, classifyCatalogDiff } from "./xcstrings-sync-check.mjs";

const de = (value) => ({ de: { stringUnit: { state: "translated", value } } });

function catalog(strings) {
  return { sourceLanguage: "en", strings, version: "1.0" };
}

const BEFORE = catalog({
  "Garden plan": { localizations: de("Gartenplan") },
  "Seed count": { comment: "Planner row", localizations: de("Saatanzahl") },
  "Watering log": { localizations: de("Gießprotokoll") }
});

const sourceComments = new Set(["Planner header", "Planner row", "Watering screen"]);
const inSource = (text) => sourceComments.has(text);

describe("classifyCatalogDiff", () => {
  it("accepts reordered keys, stale marks and comments the source carries", () => {
    const after = catalog({
      "Watering log": { comment: "Watering screen", localizations: de("Gießprotokoll") },
      "Seed count": { comment: "Planner row\nPlanner header", localizations: de("Saatanzahl") },
      "Garden plan": { extractionState: "stale", localizations: de("Gartenplan") }
    });
    const result = classifyCatalogDiff(BEFORE, after, inSource);
    expect(result.blocking).toEqual([]);
    expect(result.sync).toBe(true);
    expect(result.synced.sort()).toEqual(["Garden plan", "Seed count", "Watering log"]);
  });

  it("treats a pure reorder as sync with nothing synced", () => {
    const reordered = catalog(Object.fromEntries(Object.entries(BEFORE.strings).reverse()));
    expect(classifyCatalogDiff(BEFORE, reordered, inSource)).toEqual({
      sync: true,
      synced: [],
      blocking: []
    });
  });

  it("blocks a comment the committed source does not carry", () => {
    const after = catalog({
      ...BEFORE.strings,
      "Garden plan": { comment: "Draft from another edit", localizations: de("Gartenplan") }
    });
    const result = classifyCatalogDiff(BEFORE, after, inSource);
    expect(result.sync).toBe(false);
    expect(result.blocking).toEqual([
      { key: "Garden plan", reason: 'comment not in committed source: "Draft from another edit"' }
    ]);
  });

  it("blocks added and removed keys, changed translations and header edits", () => {
    const { "Watering log": _removed, ...rest } = BEFORE.strings;
    const after = {
      ...catalog({
        ...rest,
        "Seed count": { comment: "Planner row", localizations: de("Anzahl Samen") },
        "Harvest date": { localizations: de("Erntedatum") }
      }),
      version: "1.1"
    };
    const reasons = classifyCatalogDiff(BEFORE, after, inSource).blocking.map(
      ({ key, reason }) => `${key ?? "(catalog)"}: ${reason}`
    );
    expect(reasons.sort()).toEqual([
      "(catalog): catalog header changed",
      "Harvest date: key added",
      "Seed count: translation changed",
      "Watering log: key removed"
    ]);
  });
});

describe("checkWorkingTree", () => {
  it("reads HEAD and the committed Swift comments from git", () => {
    const root = makeTempDirSync("xcstrings-sync-");
    const run = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    run("init", "-q");
    run("config", "user.email", "dev@example.com");
    run("config", "user.name", "Test Dev");
    const file = "App/Localizable.xcstrings";
    mkdirSync(path.join(root, "App"));
    writeFileSync(path.join(root, file), JSON.stringify(BEFORE, null, 2));
    writeFileSync(
      path.join(root, "App/Planner.swift"),
      'let title = String(localized: "Garden plan", comment: "Planner header")\n'
    );
    run("add", ".");
    run("commit", "-q", "-m", "seed");

    const synced = catalog({
      ...BEFORE.strings,
      "Garden plan": { comment: "Planner header", localizations: de("Gartenplan") }
    });
    writeFileSync(path.join(root, file), JSON.stringify(synced, null, 2));
    expect(checkWorkingTree([file], root)).toEqual([
      { file, sync: true, synced: ["Garden plan"], blocking: [] }
    ]);

    const foreign = catalog({
      ...BEFORE.strings,
      "Garden plan": { comment: "Uncommitted wording", localizations: de("Gartenplan") }
    });
    writeFileSync(path.join(root, file), JSON.stringify(foreign, null, 2));
    expect(checkWorkingTree([file], root)[0].sync).toBe(false);
  });
});
