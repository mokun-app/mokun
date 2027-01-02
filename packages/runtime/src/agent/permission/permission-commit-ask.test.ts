import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { createSessionShellGrants } from "../../permissions/session-shell-grants.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import type { PermissionAskHostContext, PermissionRememberRule } from "./permission-ask-types.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

function chat(context: Partial<PermissionAskHostContext> = {}) {
  const root = realpathSync(makeTempDirSync("commit-ask-"));
  execFileSync("git", ["init", "-q", root]);
  const offers: (PermissionRememberRule | undefined)[] = [];
  const grants = createSessionShellGrants();
  const run = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    {
      ask: (async (
        _call: unknown,
        _reason: string,
        _lifecycle: unknown,
        options: { prompt: { rememberRule?: PermissionRememberRule } }
      ) => {
        const rule = options.prompt.rememberRule;
        offers.push(rule);
        return { allowed: true, ...(rule ? { rememberRule: rule.rule } : {}) };
      }) as never
    },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    root,
    undefined,
    undefined,
    () => ({ osSandboxActive: true, shellAutoApprove: true, allowedCommands: [], ...context }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    grants
  )!(async () => "ran")!;
  const send = (name: string, args: Record<string, unknown>) =>
    run({ id: "c-1", type: "function", function: { name, arguments: JSON.stringify(args) } });
  return { offers, grants, send };
}

const COMMITS: [string, Record<string, unknown>][] = [
  ["git", { action: "commit", message: "Add boats", stageAll: true }],
  ["shell_exec", { command: "git add -A && git commit -m 'Add boats'" }]
];

describe("a commit of the agent", () => {
  it.each(COMMITS)("is asked in Accept edits, once per chat (%s)", async (name, args) => {
    const { offers, send } = chat();
    expect(await send(name, args)).toBe("ran");
    expect(offers.map((rule) => rule?.label)).toEqual(["git commit"]);
    for (const [other, otherArgs] of COMMITS) expect(await send(other, otherArgs)).toBe("ran");
    expect(offers).toHaveLength(1);
  });

  const push = { number: 4, branch: "boats", granted: false, allow: () => {} };
  it.each<[string, Partial<PermissionAskHostContext>]>([
    ["Full auto", { approvalMode: "full-auto" }],
    ["a run with nobody there", { commitsAllowed: true }],
    ["the care for a pull request", { pullRequestPush: push }]
  ])("is not asked in %s", async (_name, context) => {
    const { offers, send } = chat(context);
    for (const [name, args] of COMMITS) expect(await send(name, args)).toBe("ran");
    expect(offers).toEqual([]);
  });

  it("is not asked after /commit, until the user orders something else", async () => {
    const { offers, grants, send } = chat();
    grants.commitOrdered = true;
    await send(...COMMITS[0]!);
    await send(...COMMITS[1]!);
    expect(offers).toEqual([]);
    grants.commitOrdered = false;
    await send(...COMMITS[0]!);
    expect(offers).toHaveLength(1);
  });

  it("does not ask about a shell line the user allowed in the project", async () => {
    const { offers, send } = chat({ allowedCommands: ["git add", "git commit"] });
    await send(...COMMITS[1]!);
    expect(offers).toEqual([]);
  });
});
