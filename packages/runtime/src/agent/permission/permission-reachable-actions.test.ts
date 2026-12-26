import os from "node:os";
import path from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { buildPathAllowRules } from "../../permissions/path-allowlist.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { approvedExternalReadRoots } from "../../tools/approval/external-read-approval.js";
import { planModeRefusal } from "../../permissions/approval-mode.js";
import { validateSandbox } from "../../workspace/guards.js";
import {
  applySubAgentPerCallGuard,
  resolveSubAgentGuardContext
} from "../sub-agent/sub-agent-per-call-guards.js";
import { evaluateReadBoundary } from "../policy/path-boundary-policy.js";
import { handleWorkspaceReadTool } from "../../tools/definitions/handlers/workspace-read-tool-handlers.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { type PermissionController } from "./permission-ask-types.js";
import {
  DEFAULT_TOOL_RISK_MAP,
  resolveToolRiskMapForWriteReview
} from "../turn/tool-call/tool-risk-map.js";
import { formatPermissionRejection } from "../../permissions/permission-resolution.js";

const call = (name: string, args: Record<string, unknown>) => ({
  id: `call-${name}`,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});

function build(options: {
  engine?: PermissionPolicyEngine;
  ask?: PermissionController["ask"];
  root: string;
  mode?: "plan" | "accept-edits";
  riskMap?: Record<string, "low" | "medium">;
  readRoots?: string[];
}) {
  const { root, mode = "accept-edits" } = options;
  return createPermissionMiddleware(
    options.engine ?? new PermissionPolicyEngine([]),
    { ask: options.ask ?? vi.fn(async () => true) },
    options.riskMap ?? DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    root,
    undefined,
    undefined,
    () => ({
      osSandboxActive: false,
      shellAutoApprove: false,
      allowedCommands: [],
      approvalMode: mode
    }),
    undefined,
    undefined,
    undefined,
    ...(options.readRoots ? [() => options.readRoots!] : [])
  );
}

describe("checkpointed delete, move and revert", () => {
  const root = "/Users/me/project";

  it("run inside the workspace without a dialog", async () => {
    const ask = vi.fn(async () => false);
    const run = build({ ask, root })(async () => "ran")!;
    expect(await run(call("workspace_delete", { path: "src/old.ts" }))).toBe("ran");
    expect(await run(call("workspace_delete", { paths: ["a", "b"], recursive: true }))).toBe("ran");
    expect(await run(call("workspace_move", { from: "a.ts", to: "lib/a.ts" }))).toBe("ran");
    expect(
      await run(call("workspace_revert", { scope: "current_submit", cause: "wrong file" }))
    ).toBe("ran");
    expect(ask).not.toHaveBeenCalled();
  });

  it("still ask outside the workspace and refuse harness-owned and plan-mode targets", async () => {
    const ask = vi.fn(async () => false);
    const run = build({ ask, root })(async () => "ran")!;
    expect(await run(call("workspace_delete", { path: "/Users/me/other/x.ts" }))).not.toBe("ran");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(await run(call("workspace_delete", { path: ".mokun/state.json" }))).toMatch(
      /harness_owned_path/
    );
    const planned = build({ ask, root, mode: "plan" })(async () => "ran")!;
    expect(await planned(call("workspace_delete", { path: "src/old.ts" }))).toMatch(
      /\[plan mode\]/
    );
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("ask again when the user turned on risky write review", async () => {
    const ask = vi.fn(async () => true);
    const run = build({
      ask,
      root,
      riskMap: resolveToolRiskMapForWriteReview("risky")
    })(async () => "ran")!;
    await run(call("workspace_delete", { path: "src/old.ts" }));
    await run(call("workspace_move", { from: "a.ts", to: "b.ts" }));
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe("a denial leaves a way out", () => {
  it("tells the model not to repeat a call the user declined", async () => {
    const run = build({ ask: async () => false, root: "/ws" })(async () => "ran")!;
    const refused = await run(call("shell_exec", { command: "npm test" }));
    expect(refused).toMatch(/^\[permission denied by user\]/);
    expect(refused).toContain("Do not repeat this call");
    expect(formatPermissionRejection("user_denied")).toContain("ask the user");
  });

  it("ends a plan-mode refusal with the same line and names no tool but the refused one", () => {
    const refusal = planModeRefusal("plan", "workspace_create", '{"path":"a.ts","content":"x"}');
    expect(refusal).toContain("Do not repeat this call");
    expect(refusal).not.toMatch(/workspace_(read|ls|search)/);
  });
});

describe("plan mode and shell", () => {
  it("lets provably read-only commands through and refuses everything else", () => {
    const shell = (command: string) =>
      planModeRefusal("plan", "shell_exec", JSON.stringify({ command }));
    for (const command of ["git log --oneline -5", "ls -la src", "git status && git diff --stat"]) {
      expect(shell(command), command).toBeUndefined();
    }
    for (const command of [
      "rm -rf dist",
      "ls > listing.txt",
      "git commit -am x",
      "npx tsc --noEmit"
    ]) {
      expect(shell(command), command).toMatch(/\[plan mode\]/);
    }
    expect(planModeRefusal("plan", "shell_start", '{"command":"tail -f app.log"}')).toBeUndefined();
    expect(planModeRefusal("plan", "shell_start", '{"command":"npm run dev"}')).toMatch(
      /\[plan mode\]/
    );
  });

  it("changes nothing outside plan mode", () => {
    expect(
      planModeRefusal("accept-edits", "shell_exec", '{"command":"rm -rf dist"}')
    ).toBeUndefined();
  });
});

describe("reading outside the workspace", () => {
  function setup() {
    const base = makeTempDirSync("mokun-external-read-");
    const workspace = path.join(base, "project");
    const outside = path.join(base, "elsewhere");
    mkdirSync(workspace, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(path.join(outside, "dev.log"), "listening on 3000\n");
    writeFileSync(path.join(outside, ".env"), "TOKEN=abc\n");
    return { workspace, outside, log: path.join(outside, "dev.log") };
  }

  /** The tool as the executor runs it: through the real read handler. */
  const readHandler =
    (workspace: string) =>
    async (toolCall: { function: { name: string; arguments: string } }): Promise<string> =>
      (await handleWorkspaceReadTool(
        toolCall.function.name,
        JSON.parse(toolCall.function.arguments) as Record<string, unknown>,
        { workspaceRoot: workspace }
      )) ?? "";

  it("asks once, offers the folder, and the approved call reads the file", async () => {
    const { workspace, outside, log } = setup();
    let offered: string | undefined;
    const ask = vi.fn(async (_c, _r, _l, context) => {
      offered = context?.rememberablePathPrefix;
      return true;
    });
    const run = build({ ask: ask as PermissionController["ask"], root: workspace })(
      readHandler(workspace)
    )!;
    const answer = await run(call("workspace_read", { path: log }));
    expect(answer).toContain("listening on 3000");
    expect(offered).toBe(outside);
    expect(ask).toHaveBeenCalledTimes(1);
    // The approval lives only inside the approved call.
    expect(approvedExternalReadRoots()).toEqual([]);
  });

  it("without the permission plane the same read stays refused", async () => {
    const { workspace, log } = setup();
    const answer = await readHandler(workspace)(call("workspace_read", { path: log }));
    expect(answer).toContain("escapes workspace sandbox");
  });

  it("a declined dialog reads nothing", async () => {
    const { workspace, log } = setup();
    const handler = vi.fn(async () => "ran");
    const run = build({ ask: async () => false, root: workspace })(handler)!;
    expect(await run(call("workspace_read", { path: log }))).toMatch(/BLOCKED: outside_workspace/);
    expect(handler).not.toHaveBeenCalled();
  });

  it("a remembered folder answers without a dialog, listings included", async () => {
    const { workspace, outside } = setup();
    const ask = vi.fn(async () => false);
    const engine = new PermissionPolicyEngine(
      buildPathAllowRules([{ pathPrefix: outside, access: "read" }])
    );
    const run = build({ engine, ask, root: workspace })(readHandler(workspace))!;
    expect(await run(call("workspace_read", { path: path.join(outside, "dev.log") }))).toContain(
      "listening on 3000"
    );
    expect(await run(call("workspace_ls", { path: outside }))).toContain("dev.log");
    expect(ask).not.toHaveBeenCalled();
  });

  it("never opens credential files through the approval, ask or no ask", async () => {
    const { workspace, outside } = setup();
    const ask = vi.fn(async () => true);
    const handler = vi.fn(async () => "ran");
    const engine = new PermissionPolicyEngine(
      buildPathAllowRules([{ pathPrefix: outside, access: "read" }])
    );
    const run = build({ ask, root: workspace })(handler)!;
    const dotenv = await run(call("workspace_read", { path: path.join(outside, ".env") }));
    const sshKey = await run(
      call("workspace_read", { path: path.join(os.homedir(), ".ssh", "id_rsa") })
    );
    const npmrc = await run(call("workspace_read", { path: "~/.npmrc" }));
    for (const answer of [dotenv, sshKey, npmrc])
      expect(answer).toMatch(/BLOCKED: credential_store/);
    expect(ask).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();

    // A remembered folder skips the dialog but the read tool itself still refuses the stores.
    const remembered = build({ engine, ask, root: workspace })(readHandler(workspace))!;
    const viaRule = await remembered(call("workspace_read", { path: path.join(outside, ".env") }));
    expect(viaRule).not.toContain("TOKEN=abc");
    expect(() => validateSandbox(workspace, "~/.ssh/id_rsa", [os.homedir()])).toThrow(
      /credential store/
    );
    expect(() => validateSandbox(workspace, "~/.npmrc", [os.homedir()])).toThrow(
      /credential store/
    );
  });
});

describe("reading inside a grant needs no question", () => {
  const root = "/Users/me/project";
  const grants = [
    "/Users/me/.mokun/skills/report-builder",
    "/Users/me/reference/specs",
    "/Users/me/Documents/attached"
  ];
  const paths = [
    "/Users/me/.mokun/skills/report-builder/SKILL.md",
    "/Users/me/reference/specs/api.md",
    "/Users/me/Documents/attached/notes.txt"
  ];

  it("passes the main run for every grant and still asks elsewhere", async () => {
    const ask = vi.fn(async () => false);
    const run = build({ ask, root, readRoots: grants })(async () => "ran")!;
    for (const file of paths) {
      expect(await run(call("workspace_read", { path: file })), file).toBe("ran");
    }
    expect(await run(call("workspace_ls", { path: "/Users/me/reference/specs" }))).toBe("ran");
    expect(ask).not.toHaveBeenCalled();
    expect(await run(call("workspace_read", { path: "/Users/me/Downloads/x.txt" }))).not.toBe(
      "ran"
    );
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("passes a sub-agent that carries the parent's roots, and refuses other folders", async () => {
    const guard = (file: string, readRoots?: string[]) =>
      applySubAgentPerCallGuard(
        call("workspace_read", { path: file }),
        resolveSubAgentGuardContext({
          parentBrief: {
            harness: {
              servingClass: "local_fragile",
              greenfieldMode: false,
              stackBootstrapped: false,
              scaffoldEstablished: false,
              bootstrapRecovery: "off"
            },
            ...(readRoots ? { readRoots } : {})
          },
          cwd: root,
          agentType: "explore" as never
        })
      );
    for (const file of paths) expect((await guard(file, grants)).blocked, file).toBe(false);
    expect((await guard("/Users/me/Downloads/x.txt", grants)).blocked).toBe(true);
    expect((await guard(paths[0]!)).blocked).toBe(true);
  });

  it("keeps the credential rule: a store is denied outside a grant", () => {
    const store = path.join(os.homedir(), ".ssh", "id_rsa");
    const verdict = (allowed: string[]) =>
      evaluateReadBoundary({
        paths: [store],
        toolName: "workspace_read",
        workspaceRoot: root,
        allowedPathPrefixes: allowed
      }).decision;
    expect(verdict(grants)).toBe("deny");
    // Under a grant the boundary lets it through; the read tool itself still refuses it.
    expect(verdict([os.homedir()])).toBe("allow");
    expect(() => validateSandbox(root, store, [os.homedir()])).toThrow(/credential store/);
  });
});
