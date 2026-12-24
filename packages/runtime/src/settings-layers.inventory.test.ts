import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  GLOBAL_PROJECT_DEFAULT_KEYS,
  GLOBAL_PROVIDER_SETTING_KEYS,
  GLOBAL_SEEDABLE_KEYS,
  GLOBAL_UNSEEDABLE_KEYS
} from "./settings/global-provider-settings.js";
import {
  PROJECT_SAFE_SETTING_KEYS,
  USER_CONSENT_SETTING_KEYS
} from "./settings/project-setting-keys.js";
import { PROJECT_SCOPED_SETTING_KEYS } from "./settings/settings-persistence.js";

const here = path.dirname(fileURLToPath(import.meta.url));

function appSettingsKeys(): string[] {
  const file = path.join(here, "settings", "app-settings.ts");
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  const keys: string[] = [];
  source.forEachChild((node) => {
    if (!ts.isInterfaceDeclaration(node) || node.name.text !== "AppSettings") return;
    for (const member of node.members) {
      if (ts.isPropertySignature(member) && ts.isIdentifier(member.name)) {
        keys.push(member.name.text);
      }
    }
  });
  return keys;
}

describe("AppSettings layers", () => {
  const layers: Record<string, readonly string[]> = {
    app: GLOBAL_PROVIDER_SETTING_KEYS,
    projectSafe: PROJECT_SAFE_SETTING_KEYS,
    userConsent: USER_CONSENT_SETTING_KEYS
  };

  it("puts every AppSettings key in exactly one layer (classify a new setting)", () => {
    const keys = appSettingsKeys();
    expect(keys.length).toBeGreaterThan(50);
    const problems: string[] = [];
    for (const key of keys) {
      const owners = Object.entries(layers)
        .filter(([, list]) => list.includes(key))
        .map(([name]) => name);
      if (owners.length !== 1) problems.push(`${key}: ${owners.join("+") || "unclassified"}`);
    }
    for (const [name, list] of Object.entries(layers)) {
      for (const key of list)
        if (!keys.includes(key)) problems.push(`${name} lists unknown ${key}`);
      if (new Set(list).size !== list.length) problems.push(`${name} lists a key twice`);
    }
    expect(problems).toEqual([]);
  });

  it("marks every app-wide key seedable or unseedable from a project file", () => {
    const problems: string[] = [];
    for (const key of GLOBAL_PROVIDER_SETTING_KEYS) {
      const seedable = (GLOBAL_SEEDABLE_KEYS as readonly string[]).includes(key);
      const unseedable = (GLOBAL_UNSEEDABLE_KEYS as readonly string[]).includes(key);
      if (seedable === unseedable) problems.push(`${key}: ${seedable ? "both" : "unclassified"}`);
    }
    expect(problems).toEqual([]);
  });

  it("keeps a switch the app holds a value for a sealed, project-scoped override", () => {
    const problems: string[] = [];
    for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
      if (!(USER_CONSENT_SETTING_KEYS as readonly string[]).includes(key)) {
        problems.push(`${key}: not a user-consent key`);
      }
      if (!(PROJECT_SCOPED_SETTING_KEYS as readonly string[]).includes(key)) {
        problems.push(`${key}: not project-scoped`);
      }
      if ((GLOBAL_PROVIDER_SETTING_KEYS as readonly string[]).includes(key)) {
        problems.push(`${key}: also in the provider slice, which would override every project`);
      }
    }
    expect(problems).toEqual([]);
  });
});
