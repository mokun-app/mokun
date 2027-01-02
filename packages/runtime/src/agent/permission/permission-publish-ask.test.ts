import { execFileSync } from "node:child_process";

import { makeTempDirSync } from "@mokun/core/test-support";

import type { PullRequestPush } from "./permission-ask-types.js";
import { describe, expect, it, vi } from "vitest";
import { APPROVAL_MODES, type ApprovalMode } from "../../permissions/approval-mode.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { lookupMcpToolRisk } from "../../tools/mcp-tool-policy.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { pushQuestion } from "./permission-push-ask.js";
import { type PermissionController } from "./permission-ask-types.js";
import type { McpToolFacts } from "../../mcp/mcp-tool-ownership.js";
import {
  createSessionShellGrants,
  type SessionShellGrants
} from "../../permissions/session-shell-grants.js";
import { parseSessionMcpRule, sessionMcpRule } from "../../permissions/session-shell-rules.js";
import type { UntrustedFlowCheck } from "../provenance/data-flow-ask.js";
import { renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";

const READ_ONLY_TOOL = "mcp_pantry_list_jars";
const WRITE_TOOL = "mcp_pantry_post_note";

const UNDECLARED: McpToolFacts = {
  serverId: "pantry",
  readOnly: false,
  destructive: false,
  openWorld: undefined,
  title: undefined,
  description: "",
  inputSchema: undefined
};

function middlewareFor(
  mode: ApprovalMode,
  ask: PermissionController["ask"],
  allowedMcpTools: string[] = [],
  extra: {
    facts?: Record<string, Partial<McpToolFacts>>;
    untrustedFlow?: UntrustedFlowCheck;
    grants?: SessionShellGrants;
    push?: PullRequestPush;
    allowRule?: string;
  } = {}
) {
  const engine = new PermissionPolicyEngine([]);
  const rule = extra.allowRule && parsePermissionRule(extra.allowRule, "allow", "user");
  if (rule) engine.setSettingsRules("/ws", [rule]);
  const middleware = createPermissionMiddleware(
    engine,
    { ask },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws",
    undefined,
    (name, context) => lookupMcpToolRisk(name, allowedMcpTools, context?.isMcpToolReadOnly),
    () => ({
      osSandboxActive: true,
      shellAutoApprove: true,
      allowedCommands: [],
      approvalMode: mode,
      ...(extra.push ? { pullRequestPush: extra.push } : {}),
      isMcpToolReadOnly: (name: string) => name === READ_ONLY_TOOL,
      mcpToolFacts: (name: string) => {
        const declared = extra.facts?.[name];
        return declared && { ...UNDECLARED, ...declared };
      }
    }),
    undefined,
    undefined,
    extra.untrustedFlow,
    undefined,
    undefined,
    extra.grants
  )!;
  return (run: (call: ProviderToolCall) => Promise<string>) => middleware(run)!;
}

const call = (name: string, args: Record<string, unknown>) => ({
  id: `${name}-1`,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});
const git = (args: Record<string, unknown>) => call("git", args);

describe("a call that publishes beyond this machine asks in every approval mode", () => {
  for (const mode of APPROVAL_MODES.filter((entry) => entry !== "plan")) {
    it(`${mode}: git push asks as a forced dialog that names branch and remote`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);
      const run = vi.fn(async () => "ran");

      await middlewareFor(mode, ask)(run)(
        git({ action: "push", remote: "upstream", branch: "beds" })
      );

      expect(ask).toHaveBeenCalledTimes(1);
      const [, reason, , context] = ask.mock.calls[0]!;
      expect(reason).toContain("push branch beds to upstream");
      expect(reason).toContain("outside this computer");
      expect(context?.forceDialog).toBe(true);
      expect(context?.prompt.rememberRule).toBeUndefined();
      expect(run).toHaveBeenCalledTimes(1);
    });

    it(`${mode}: a pull request create asks`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);

      await middlewareFor(mode, ask)(async () => "ran")(
        git({ action: "pr_review", operation: "create", title: "Add herb bed" })
      );

      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.calls[0]![1]).toContain("pull request “Add herb bed”");
    });

    it(`${mode}: a tool its server does not declare read-only asks`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);

      await middlewareFor(mode, ask)(async () => "ran")(call(WRITE_TOOL, { text: "hi" }));

      expect(ask).toHaveBeenCalledTimes(1);
      expect(ask.mock.calls[0]![1]).toContain("does not say what this tool does");
      expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
    });
  }

  it("full-auto: reads of git and of a read-only MCP tool run without a dialog", async () => {
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const middleware = middlewareFor("full-auto", ask)(async () => "ran");

    for (const args of [
      { action: "status" },
      { action: "diff" },
      { action: "log" },
      { action: "pr_review", operation: "checks" }
    ]) {
      expect(await middleware(git(args))).toBe("ran");
    }
    expect(await middleware(call(READ_ONLY_TOOL, {}))).toBe("ran");
    expect(ask).not.toHaveBeenCalled();
  });

  it("an MCP tool on the user's always-allow list runs unasked, as in ask mode", async () => {
    const ask = vi.fn<PermissionController["ask"]>(async () => true);

    await middlewareFor("full-auto", ask, [WRITE_TOOL])(async () => "ran")(call(WRITE_TOOL, {}));

    expect(ask).not.toHaveBeenCalled();
  });

  it("does not run, and tells the model nothing was published, when the user declines", async () => {
    const run = vi.fn(async () => "ran");

    const result = await middlewareFor("full-auto", async () => false)(run)(
      git({ action: "push" })
    );

    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("nothing was published");
  });

  it("is refused without a dialog in plan mode", async () => {
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const run = vi.fn(async () => "ran");

    await middlewareFor("plan", ask)(run)(git({ action: "push" }));

    expect(ask).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});

describe("pushQuestion", () => {
  it("names every commit the remote does not have yet, and only those", () => {
    const root = makeTempDirSync("mokun-push-ask-");
    const identity = ["-c", "user.name=Sam Example", "-c", "user.email=sam@example.com"];
    const run = (...args: string[]) =>
      execFileSync("git", [...identity, "-c", "commit.gpgsign=false", ...args], { cwd: root });
    const commit = (subject: string) => run("commit", "-q", "--allow-empty", "-m", subject);
    const question = () =>
      renderBasePhrase(pushQuestion("git", { action: "push" }, root, undefined)!.phrase);
    run("init", "-q", "-b", "beds");
    commit("Start");
    run("update-ref", "refs/remotes/origin/beds", "HEAD");
    expect(question()).not.toContain("Commits it sends");

    commit("Round up");
    commit("Date the `price` table");
    expect(question()).toContain(
      "push branch beds to origin. Commits it sends: `Date the 'price' table`, `Round up`. This"
    );
    for (const n of [1, 2, 3, 4, 5]) commit(`Step ${n}`);
    expect(question()).toContain("`Step 1`, +2.");
  });
});

describe("an MCP call's question follows what its server declared", () => {
  const askOnce = () => vi.fn<PermissionController["ask"]>(async () => true);

  it("runs unasked what a permission rule of the user allows, whatever the server declared", async () => {
    const facts = { [WRITE_TOOL]: { destructive: true, openWorld: true } };
    for (const [allowRule, asks] of [
      [`mcp__pantry__post_note`, 0],
      [`mcp__larder__post_note`, 1]
    ] as const) {
      const ask = askOnce();
      const middleware = middlewareFor("accept-edits", ask, [], { facts, allowRule });
      expect(await middleware(async () => "ran")(call(WRITE_TOOL, {}))).toBe("ran");
      expect(ask, allowRule).toHaveBeenCalledTimes(asks);
    }
  });

  it("offers a tool the server says nothing about for the rest of the chat", async () => {
    const ask = askOnce();
    await middlewareFor("full-auto", ask)(async () => "ran")(call(WRITE_TOOL, { text: "hi" }));

    const prompt = ask.mock.calls[0]![3]!.prompt;
    expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
    expect(parseSessionMcpRule(prompt.rememberRule!.rule)).toBe(WRITE_TOOL);
    expect(prompt.rememberRule!.label).toBe("Pantry · Post Note");
  });

  it("says a tool declared open-world reaches beyond this computer", async () => {
    const ask = askOnce();
    const facts = { [WRITE_TOOL]: { openWorld: true, title: "Post a note" } };
    await middlewareFor("full-auto", ask, [], { facts })(async () => "ran")(call(WRITE_TOOL, {}));

    expect(ask.mock.calls[0]![1]).toContain("reaches beyond this computer");
    expect(ask.mock.calls[0]![3]!.prompt.rememberRule!.label).toBe("Pantry · Post Note");
  });

  it("asks a destructive tool in every mode, even one that stays local, and offers the chat only", async () => {
    const ask = askOnce();
    const facts = { [WRITE_TOOL]: { destructive: true, openWorld: false } };
    await middlewareFor("full-auto", ask, [], { facts })(async () => "ran")(call(WRITE_TOOL, {}));

    expect(ask.mock.calls[0]![1]).toContain("delete or overwrite");
    expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
    expect(parseSessionMcpRule(ask.mock.calls[0]![3]!.prompt.rememberRule!.rule)).toBe(WRITE_TOOL);
    expect(ask.mock.calls[0]![3]!.prompt.suggestedPrefixes).toEqual([]);
  });

  it("leaves a tool that stays inside its own system to the approval mode", async () => {
    const facts = { [WRITE_TOOL]: { openWorld: false } };
    const unasked = askOnce();
    await middlewareFor("full-auto", unasked, [], { facts })(async () => "ran")(
      call(WRITE_TOOL, {})
    );
    expect(unasked).not.toHaveBeenCalled();

    const asked = askOnce();
    await middlewareFor("ask", asked, [], { facts })(async () => "ran")(call(WRITE_TOOL, {}));
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked.mock.calls[0]![3]?.forceDialog).toBeUndefined();
  });

  for (const mode of ["ask", "full-auto"] as const) {
    it(`${mode}: a chat answer covers the tool's later calls in that chat only`, async () => {
      const grants = createSessionShellGrants();
      const ask = vi.fn<PermissionController["ask"]>(async (_call, _reason, _life, context) => ({
        allowed: true,
        rememberRule: context!.prompt.rememberRule!.rule
      }));
      const run = vi.fn(async () => "ran");
      const chat = middlewareFor(mode, ask, [], { grants })(run);

      await chat(call(WRITE_TOOL, { text: "one" }));
      await chat(call(WRITE_TOOL, { text: "two" }));
      expect(ask).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(2);

      await middlewareFor(mode, ask)(run)(call(WRITE_TOOL, { text: "other chat" }));
      expect(ask).toHaveBeenCalledTimes(2);
    });
  }

  it("still asks a chat-granted tool when a call carries what the agent read", async () => {
    const grants = createSessionShellGrants();
    grants.remember(sessionMcpRule(WRITE_TOOL, "Pantry · Post Note").rule);
    let flows = false;
    const untrustedFlow: UntrustedFlowCheck = async () =>
      flows ? textPhrase("reuses page text") : undefined;
    const ask = askOnce();
    const chat = middlewareFor("full-auto", ask, [], { untrustedFlow, grants })(async () => "ran");

    await chat(call(WRITE_TOOL, { text: "typed by the user" }));
    expect(ask).not.toHaveBeenCalled();
    flows = true;
    await chat(call(WRITE_TOOL, { text: "copied from a page" }));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
    expect(ask.mock.calls[0]![3]!.prompt.rememberRule).toBeUndefined();
  });

  it("keeps the answer per call while text the agent read flows into it", async () => {
    const ask = askOnce();
    const untrustedFlow: UntrustedFlowCheck = async () => textPhrase("reuses page text");
    await middlewareFor("full-auto", ask, [], { untrustedFlow })(async () => "ran")(
      call(WRITE_TOOL, {})
    );

    expect(ask.mock.calls[0]![3]?.forceDialog).toBe(true);
    expect(ask.mock.calls[0]![3]!.prompt.rememberRule).toBeUndefined();
  });

  it("shows the arguments as fields named by the tool's schema", async () => {
    const ask = askOnce();
    const facts = {
      [WRITE_TOOL]: {
        inputSchema: {
          type: "object",
          properties: { text: { type: "string", title: "Note text" } },
          required: ["text"]
        }
      }
    };
    await middlewareFor("full-auto", ask, [], { facts })(async () => "ran")(
      call(WRITE_TOOL, { text: "Buy basil" })
    );

    expect(ask.mock.calls[0]![3]!.prompt.fields).toEqual([
      { label: textPhrase("Note text"), value: textPhrase("Buy basil"), depth: 0 }
    ]);
  });
});

describe("loading a connector the user set up", () => {
  for (const mode of APPROVAL_MODES.filter((entry) => entry !== "plan")) {
    it(`${mode}: runs without a dialog; its tools still ask on their own`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);
      const run = vi.fn(async () => "ran");
      const chat = middlewareFor(mode, ask)(run);

      expect(await chat(call("enable_mcp_server", { server: "pantry" }))).toBe("ran");
      expect(ask).not.toHaveBeenCalled();
      await chat(call(WRITE_TOOL, { text: "hi" }));
      expect(ask).toHaveBeenCalledTimes(1);
    });
  }
});

describe("a push from a chat that looks after a pull request", () => {
  const care = (granted: boolean): PullRequestPush => ({
    number: 42,
    branch: "clamp-zoom",
    granted,
    allow: vi.fn()
  });
  const push = (args: Record<string, unknown> = {}) =>
    git({ action: "push", branch: "clamp-zoom", ...args });

  it("asks, and offers a lasting answer for that branch alone", async () => {
    const consent = care(false);
    const ask = vi.fn<PermissionController["ask"]>(async (_tool, _reason, _args, context) => ({
      allowed: true,
      rememberRule: context!.prompt.rememberRule!.rule
    }));
    await middlewareFor("ask", ask, [], { push: consent })(async () => "ran")(push());
    expect(ask.mock.calls[0]![3]!.prompt.rememberRule?.label).toBe("git push (#42)");
    expect(consent.allow).toHaveBeenCalledTimes(1);
  });

  for (const mode of APPROVAL_MODES.filter((entry) => entry !== "plan")) {
    it(`${mode}: pushes to that branch without a question once allowed`, async () => {
      const ask = vi.fn<PermissionController["ask"]>(async () => true);
      const run = middlewareFor(mode, ask, [], { push: care(true) })(async () => "ran");
      expect(await run(push())).toBe("ran");
      expect(ask).not.toHaveBeenCalled();
    });
  }

  it("still asks for another branch and another remote, with no lasting answer", async () => {
    const ask = vi.fn<PermissionController["ask"]>(async () => true);
    const run = middlewareFor("ask", ask, [], { push: care(true) })(async () => "ran");
    await run(push({ branch: "main" }));
    await run(push({ remote: "upstream" }));
    expect(ask).toHaveBeenCalledTimes(2);
    for (const [, , , context] of ask.mock.calls) {
      expect(context?.prompt.rememberRule).toBeUndefined();
    }
  });
});
