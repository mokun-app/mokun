import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { ApprovalMode } from "../../permissions/approval-mode.js";
import type { PermissionResolution } from "../../permissions/permission-resolution.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { createSessionShellGrants } from "../../permissions/session-shell-grants.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

const no: PermissionResolution = { allowed: false, code: "user_denied" };

function chat(answers: PermissionResolution[], approvalMode: ApprovalMode = "accept-edits") {
  const why: (DisplayPhrase | undefined)[] = [];
  const grants = createSessionShellGrants();
  // The sandbox has met both programs, so an escalated line is asked about at once.
  grants.claimSandboxFirst("rm x && make x");
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    {
      ask: (async (
        _call: unknown,
        _reason: string,
        _lifecycle: unknown,
        options: { prompt: { whyPhrase?: DisplayPhrase } }
      ) => {
        why.push(options.prompt.whyPhrase);
        return answers.shift() ?? { allowed: true };
      }) as never
    },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    makeTempDirSync("refused-command-"),
    undefined,
    undefined,
    () => ({ osSandboxActive: true, shellAutoApprove: true, allowedCommands: [], approvalMode }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    grants
  )!;
  const run = middleware(async () => "ran")!;
  const send = (args: Record<string, unknown>, name = "shell_exec") =>
    run({ id: "c-1", type: "function", function: { name, arguments: JSON.stringify(args) } });
  return { why, send, grants };
}

describe("a refused command", () => {
  it.each(["accept-edits", "full-auto"] as const)(
    "is asked again when it comes back inside the sandbox (%s)",
    async (mode) => {
      const { why, send } = chat([no, no], mode);
      const first = await send({ command: "make clean && make all", escalate: true });
      expect(first).toContain("[permission denied by user]");

      expect(await send({ command: "make clean" })).toContain("[permission denied by user]");
      expect(why).toHaveLength(2);
      expect(why[1]?.key).toBe("ask.card.refused_before");

      expect(await send({ command: "make docs" })).toBe("ran");
      expect(why).toHaveLength(2);
    }
  );

  it.each(["accept-edits", "full-auto"] as const)(
    "covers the file tool deleting the same file, until the user wrote (%s)",
    async (mode) => {
      const { why, send, grants } = chat([no, no, no], mode);
      await send({ command: "make && rm -f src/states.ts", escalate: true });
      for (const path of ["src/states.ts", "./src/states.ts"]) {
        expect(await send({ path }, "workspace_delete")).toContain("[permission denied by user]");
      }
      expect(why.at(-1)?.key).toBe("ask.card.refused_before");

      expect(await send({ path: "src/old.ts" }, "workspace_delete")).toBe("ran");
      expect(why).toHaveLength(3);
      grants.userWrote();
      expect(await send({ path: "src/states.ts" }, "workspace_delete")).toBe("ran");
    }
  );

  it("is free again once the user wrote", async () => {
    const { why, send, grants } = chat([no]);
    await send({ command: "make clean", escalate: true });
    grants.userWrote();
    expect(await send({ command: "make clean" })).toBe("ran");
    expect(why).toHaveLength(1);
  });
});
