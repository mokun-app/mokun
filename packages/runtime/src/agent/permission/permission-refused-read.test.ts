import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { PermissionResolution } from "../../permissions/permission-resolution.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { createSessionShellGrants } from "../../permissions/session-shell-grants.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

const call = (name: string, args: Record<string, unknown>) => ({
  id: `c-${name}`,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});

function chat(answers: PermissionResolution[]) {
  const root = makeTempDirSync("refused-read-project-");
  const outside = makeTempDirSync("refused-read-outside-");
  mkdirSync(join(outside, "lib"));
  writeFileSync(join(outside, "lib", "a.js"), "export {};\n");
  const asked: string[] = [];
  const shown: (string | undefined)[] = [];
  const grants = createSessionShellGrants();
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    {
      ask: (async (
        _call: unknown,
        reason: string,
        _lifecycle: unknown,
        options?: { reasonPhrase?: DisplayPhrase }
      ) => {
        asked.push(reason);
        shown.push(options?.reasonPhrase && renderBasePhrase(options.reasonPhrase));
        return answers.shift() ?? { allowed: true };
      }) as never
    },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    root,
    undefined,
    undefined,
    () => ({
      osSandboxActive: true,
      shellAutoApprove: true,
      allowedCommands: [],
      approvalMode: "ask"
    }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    grants
  )!;
  const send = middleware(async () => "ran")!;
  return { outside, asked, shown, send, grants };
}

describe("a refused outside read", () => {
  const no: PermissionResolution = { allowed: false, code: "user_denied" };

  it("refuses the shell command that names the folder, without another question", async () => {
    const { outside, asked, send } = chat([no]);
    const refused = await send(call("workspace_search", { pattern: "x", path: outside }));
    expect(refused).toContain("[BLOCKED: outside_workspace]");
    const before = asked.length;

    for (const args of [
      { command: `cd ${outside} && grep -r x lib` },
      { command: `cat ${outside}/lib/a.js`, escalate: true }
    ]) {
      const result = await send(call("shell_exec", args));
      expect(result).toContain("[BLOCKED: refused_read]");
      expect(result).toContain(outside);
    }
    expect(asked).toHaveLength(before);
    expect(await send(call("shell_exec", { command: "ls" }))).toBe("ran");
  });

  it("is not asked again by another tool until the user writes", async () => {
    const { outside, asked, send, grants } = chat([no, { allowed: true }]);
    await send(call("workspace_search", { pattern: "x", path: outside }));
    const again = await send(call("workspace_read", { path: join(outside, "lib", "a.js") }));
    expect(again).toContain("[BLOCKED: refused_read]");
    const above = await send(call("workspace_ls", { path: dirname(outside) }));
    expect(above).toContain("[BLOCKED: refused_read]");
    expect(asked).toHaveLength(1);

    grants.refusedReads.userWrote();
    expect(await send(call("workspace_read", { path: join(outside, "lib", "a.js") }))).toBe("ran");
    expect(asked).toHaveLength(2);
  });

  it("says in the card what the call does there, not the folder its title names", async () => {
    const { outside, shown, send } = chat([no]);
    await send(call("run_analysis", { code: "print(1)", read: [outside] }));
    expect(shown[0]).toBe("print(1)");
  });

  it("ends when the user allows the folder", async () => {
    const { outside, send, grants } = chat([no, { allowed: true }]);
    await send(call("workspace_search", { pattern: "x", path: outside }));
    grants.refusedReads.userWrote();
    expect(await send(call("workspace_search", { pattern: "x", path: outside }))).toBe("ran");
    expect(await send(call("shell_exec", { command: `ls ${outside}` }))).toBe("ran");
  });

  it("is not made by a question that was stopped", async () => {
    const { outside, send, grants } = chat([{ allowed: false, code: "cancelled" }]);
    await send(call("workspace_search", { pattern: "x", path: outside }));
    expect(grants.refusedReads.current().closed).toEqual([]);
  });
});
