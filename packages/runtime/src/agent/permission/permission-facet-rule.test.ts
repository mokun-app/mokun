import { describe, expect, it, vi } from "vitest";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { PermissionPolicyEngine, type PolicyRule } from "../../permissions/policy-engine.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

function call(name: string, args: Record<string, unknown>) {
  return {
    id: "c1",
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) }
  };
}

async function asks(
  rules: string[],
  toolName: string,
  args: Record<string, unknown>,
  folders: PolicyRule[] = []
): Promise<boolean> {
  const engine = new PermissionPolicyEngine(folders);
  engine.setSettingsRules(
    "/ws",
    rules.map((rule) => parsePermissionRule(rule, "allow", "user")!)
  );
  const ask = vi.fn(async () => false);
  const run = createPermissionMiddleware(
    engine,
    { ask },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws"
  )(async () => "ran")!;
  await run(call(toolName, args));
  return ask.mock.calls.length > 0;
}

describe("a rule that matched another facet does not answer the path question", () => {
  it("web_fetch collect into a folder outside the workspace asks despite a domain allow", async () => {
    const args = {
      url: "https://docs.example.test/page",
      mode: "collect",
      path: "/elsewhere-folder/page.html"
    };
    expect(await asks(["WebFetch(domain:docs.example.test)"], "web_fetch", args)).toBe(true);
  });

  it("the same domain allow runs a collect that stays in the workspace", async () => {
    const args = { url: "https://docs.example.test/page", mode: "collect", path: "/ws/page.html" };
    expect(await asks(["WebFetch(domain:docs.example.test)"], "web_fetch", args)).toBe(false);
  });

  it("a path-bearing allow that covers the write answers it", async () => {
    const args = {
      url: "https://docs.example.test/page",
      mode: "collect",
      path: "/granted-folder/page.html"
    };
    const folder: PolicyRule = {
      id: "remembered-write",
      decision: "allow",
      pathPrefix: "/granted-folder",
      access: "write"
    };
    expect(await asks(["WebFetch(domain:docs.example.test)"], "web_fetch", args, [folder])).toBe(
      false
    );
  });
});
