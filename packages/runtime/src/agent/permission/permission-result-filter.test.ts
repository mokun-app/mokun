import { describe, expect, it } from "vitest";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { type PermissionRuleDecision } from "../../permissions/permission-rules.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { withholdDeniedListing } from "./permission-result-filter.js";

const ROOT = "/work/space";

function engineWith(...rules: Array<[string, PermissionRuleDecision]>): PermissionPolicyEngine {
  const engine = new PermissionPolicyEngine([]);
  engine.setSettingsRules(
    ROOT,
    rules.map(([raw, decision]) => parsePermissionRule(raw, decision, "user")!)
  );
  return engine;
}

const call: ProviderToolCall = {
  id: "c1",
  type: "function",
  function: { name: "workspace_search", arguments: JSON.stringify({ pattern: "K" }) }
};

describe("withholdDeniedListing", () => {
  const hits = JSON.stringify({
    results: [
      { file: "src/a.ts", line: 1 },
      { file: "secrets/k.txt", line: 2 },
      { file: "private/p.txt", line: 3 }
    ]
  });

  it("puts the note of a JSON result in a withheld field", () => {
    const engine = engineWith(["Read(secrets/**)", "deny"], ["Read(private/**)", "ask"]);
    const out = JSON.parse(withholdDeniedListing(engine, call, ROOT, hits)) as {
      results: Array<{ file: string }>;
      withheld: Array<{ count: number; reason: string }>;
    };
    expect(out.results.map((hit) => hit.file)).toEqual(["src/a.ts"]);
    expect(out.withheld).toEqual([
      { count: 1, reason: "under denied paths" },
      { count: 1, reason: "under paths that need your OK; read them directly to be asked" }
    ]);
  });

  it("appends a line to a plain-text result", () => {
    const engine = engineWith(["Read(private/**)", "ask"]);
    const text = "src/a.ts:1: K\nprivate/p.txt:3: K";
    expect(withholdDeniedListing(engine, call, ROOT, text)).toBe(
      "src/a.ts:1: K\n[permission] 1 results under paths that need your OK; read them directly to be asked were withheld"
    );
  });
});
