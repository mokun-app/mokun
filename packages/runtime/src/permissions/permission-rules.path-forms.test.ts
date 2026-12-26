import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { evaluatePermissionRules } from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";

function decisionFor(rule: string, decision: "deny" | "ask", root: string, target: string) {
  const parsed = parsePermissionRule(rule, decision, "project")!;
  return evaluatePermissionRules([parsed], { toolName: "workspace_read", paths: [target] }, root)
    ?.decision;
}

describe("deny / ask path rules across spellings of one file", () => {
  const base = fs.realpathSync(makeTempDirSync("mokun-rule-forms-"));
  const realRoot = path.join(base, "real").replace(/\\/g, "/");
  const linkRoot = path.join(base, "link").replace(/\\/g, "/");
  fs.mkdirSync(`${realRoot}/secrets`, { recursive: true });
  fs.symlinkSync(realRoot, linkRoot);

  const globForms = ["Read(secrets/**)", "Read(./secrets/**)", "Read(secrets/*)", "Read(**/k)"];
  const callSpellings = [`${linkRoot}/secrets/k`, `${realRoot}/secrets/k`, "secrets/k"];

  for (const decision of ["deny", "ask"] as const) {
    for (const root of [linkRoot, realRoot]) {
      for (const glob of globForms) {
        for (const target of callSpellings) {
          it(`${decision} ${glob} in ${root === linkRoot ? "link" : "real"} root fires for ${target.replace(base, "")}`, () => {
            expect(decisionFor(glob, decision, root, target)).toBe(decision);
          });
        }
      }
    }
  }

  it.each(["Read(secrets)", "Read(./secrets)", "Read(secrets/)"])(
    "a bare directory rule %s covers its contents when denied, not when allowed",
    (rule) => {
      expect(decisionFor(rule, "deny", realRoot, `${realRoot}/secrets/k`)).toBe("deny");
      expect(decisionFor(rule, "deny", realRoot, `${realRoot}/secrets`)).toBe("deny");
      expect(decisionFor(rule, "deny", realRoot, `${realRoot}/secrets-other/k`)).toBeUndefined();
      const allow = parsePermissionRule(rule, "allow", "project")!;
      expect(
        evaluatePermissionRules(
          [allow],
          { toolName: "workspace_read", paths: [`${realRoot}/secrets/k`] },
          realRoot
        )
      ).toBeUndefined();
    }
  );

  it("folds Unicode normalization of deny rules", () => {
    const nfd = "café";
    const nfc = "café";
    expect(decisionFor(`Read(${nfc}/**)`, "deny", realRoot, `${realRoot}/${nfd}/k`)).toBe("deny");
    expect(decisionFor(`Read(${nfd}/**)`, "ask", realRoot, `${realRoot}/${nfc}/k`)).toBe("ask");
  });
});
