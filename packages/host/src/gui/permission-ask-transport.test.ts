import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  AgentStore,
  createPermissionMiddleware,
  enqueuePermissionAsk,
  createSessionShellGrants,
  ownedResourcesOfSession,
  PermissionPolicyEngine,
  type ProviderToolCall
} from "@mokun/runtime";

// The session ledger is read through the runtime export; the wiring under test
// is that the transport asks for the asking chat's own session id.
const ownedResources = vi.hoisted(() => vi.fn((_sessionId: string): unknown[] => []));
vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  ownedResourcesOfSession: ownedResources
}));

import type { SessionScope } from "./session-scope.js";
import { answerAsksHeadless } from "../headless-exec.js";
import { resolveGuiPermissionAsk } from "@mokun/runtime";

const ALLOW_ALL = [{ id: "allow-all", decision: "allow" as const }];

/**
 * The real middleware wired to the real GUI controller, with every host
 * auto-approval turned on: a forced ask must still park a dialog, and the call
 * must not run before the user answers.
 */
function harness(rules: ConstructorParameters<typeof PermissionPolicyEngine>[0] = ALLOW_ALL) {
  const workspace = makeTempDirSync("mokun-ask-");
  const store = new AgentStore();
  const scope = {
    store,
    sessionId: "ask-session",
    browserPane: { state: () => ({ url: "http://localhost:5173/", tabs: [] }) }
  } as unknown as SessionScope;
  const run = vi.fn(async () => "ran");
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine(rules),
    {
      ask: (toolCall, _reason, lifecycle, context) =>
        resolveGuiPermissionAsk(scope, toolCall, lifecycle, context)
    },
    {
      shell_wait: "low",
      workspace_browser_verify: "low",
      download_file: "medium",
      shell_exec: "medium"
    },
    undefined,
    undefined,
    undefined,
    workspace,
    undefined,
    undefined,
    // As the GUI wires it: the plane's host facts carry the chat's own ledger.
    () => ({
      osSandboxActive: true,
      shellAutoApprove: true,
      allowedCommands: ["curl"],
      approvalMode: "full-auto",
      ownedResources: ownedResourcesOfSession("ask-session")
    }),
    undefined,
    undefined,
    async (toolCall) =>
      toolCall.function.name === "download_file"
        ? { key: "text", args: { text: "this download uses a URL from a web page" } }
        : undefined
  );
  const call = (name: string, args: Record<string, unknown>): ProviderToolCall => ({
    id: `call-${name}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  });
  return { store, run, execute: (c: ProviderToolCall) => middleware(run)!(c), call };
}

const cases: Array<[string, string, Record<string, unknown>, string]> = [
  [
    "shell_wait to a public URL",
    "shell_wait",
    { task_id: "t1", wait_for: "url", url: "https://example.com/health" },
    "https://example.com/health"
  ],
  [
    "workspace_browser_verify with the pane's signed-in state",
    "workspace_browser_verify",
    { url: "https://bank.example/a", storage_state: "session" },
    "https://bank.example/a"
  ],
  [
    "download_file with a provenance ask",
    "download_file",
    { url: "https://example.com/a.zip", path: "a.zip" },
    "web page"
  ]
];

describe("GUI permission controller: a forced ask is a dialog", () => {
  it.each(cases)("%s parks a dialog and waits for the answer", async (_n, name, args, shown) => {
    const { store, run, execute, call } = harness();
    const result = execute(call(name, args));
    await vi.waitFor(() => expect(store.getState().pendingPermission).toBeDefined());
    const pending = store.getState().pendingPermission!;
    expect(pending.toolName).toBe(name);
    expect(pending.reason).toContain(shown);
    expect(pending.suggestedPrefixes ?? []).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    pending.resolve({ allowed: true });
    expect(await result).toBe("ran");
    expect(run).toHaveBeenCalledOnce();
  });

  it.each(cases)("%s does not run when the user declines", async (_n, name, args) => {
    const { store, run, execute, call } = harness();
    const result = execute(call(name, args));
    await vi.waitFor(() => expect(store.getState().pendingPermission).toBeDefined());
    store.getState().pendingPermission!.resolve({ allowed: false, code: "user_denied" });
    expect(await result).toContain("denied");
    expect(run).not.toHaveBeenCalled();
  });

  it("still lets an unforced shell_wait on this machine through without a dialog", async () => {
    const { store, execute, call } = harness();
    const result = await execute(
      call("shell_wait", { task_id: "t1", wait_for: "url", url: "http://localhost:5173/" })
    );
    expect(result).toBe("ran");
    expect(store.getState().pendingPermission).toBeUndefined();
  });
});

describe("mokun exec: nobody answers the parked ask", () => {
  const exec = (dangerouslySkipSandbox: boolean) => {
    const h = harness();
    const denied: string[] = [];
    const scope = { store: h.store } as unknown as SessionScope;
    const stop = answerAsksHeadless(
      scope,
      { dangerouslySkipSandbox } as Parameters<typeof answerAsksHeadless>[1],
      denied
    );
    return { ...h, denied, stop };
  };

  it.each(cases)("%s is refused with the approval it needs", async (_n, name, args) => {
    const { run, execute, call, denied, stop } = exec(false);
    const result = await execute(call(name, args));
    stop();
    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("needs the user's approval");
    expect(result).not.toContain("run cancelled");
    expect(denied).toHaveLength(1);
  });

  it("answers each waiting ask once, though settling one fires the store again", () => {
    const store = new AgentStore();
    const denied: string[] = [];
    const settled: string[] = [];
    const ask = (toolCallId: string) => ({
      entry: {
        toolCallId,
        toolName: "shell_exec",
        reason: toolCallId,
        // As the card does: the tool row learns of the answer before the dialog closes.
        resolve: () => {
          settled.push(toolCallId);
          store.setState((prev) => ({ ...prev }));
        }
      }
    });
    enqueuePermissionAsk(store, ask("first"));
    enqueuePermissionAsk(store, ask("second"));
    enqueuePermissionAsk(store, ask("third"));
    const stop = answerAsksHeadless(
      { store } as unknown as SessionScope,
      { dangerouslySkipSandbox: false },
      denied
    );
    store.setState((prev) => ({ ...prev }));
    stop();
    expect(settled).toEqual(["first", "second", "third"]);
    expect(denied).toHaveLength(3);
    expect(store.getState().pendingPermission).toBeUndefined();
  });

  it.each(cases)("%s stays refused under --dangerously-skip-sandbox", async (_n, name, args) => {
    const { run, execute, call, stop } = exec(true);
    const result = await execute(call(name, args));
    stop();
    expect(run).not.toHaveBeenCalled();
    expect(result).toContain("needs the user's approval");
  });
});

describe("GUI permission controller: a removal of what this chat created", () => {
  const remove = "docker rm -f fixture-db-1";
  const owns = (...names: string[]) =>
    ownedResources.mockImplementation((sessionId: string) =>
      sessionId === "ask-session"
        ? names.map((name) => ({ engine: "docker" as const, kind: "container" as const, name }))
        : []
    );

  afterEach(() => ownedResources.mockReset());

  it("parks a dialog for a container this chat never created", async () => {
    const { store, run, execute, call } = harness([]);
    void execute(call("shell_exec", { command: remove }));
    await vi.waitFor(() => expect(store.getState().pendingPermission).toBeDefined());
    expect(run).not.toHaveBeenCalled();
  });

  it("runs without a dialog for one the chat's session ledger names", async () => {
    owns("fixture-db-1");
    const { store, run, execute, call } = harness([]);
    expect(await execute(call("shell_exec", { command: remove }))).toBe("ran");
    expect(store.getState().pendingPermission).toBeUndefined();
    expect(run).toHaveBeenCalledOnce();
    expect(ownedResources).toHaveBeenCalledWith("ask-session");
  });

  it("parks a dialog for another name, and for an escalated call", async () => {
    owns("fixture-db-1");
    const other = harness([]);
    void other.execute(other.call("shell_exec", { command: "docker rm -f fixture-db-2" }));
    await vi.waitFor(() => expect(other.store.getState().pendingPermission).toBeDefined());
    const escalated = harness([]);
    const escalate = escalated.call("shell_exec", { command: remove, escalate: true });
    // The first escalate of a program runs inside the sandbox once; the repeat is the real ask.
    expect(await escalated.execute(escalate)).toContain("ran");
    expect(escalated.store.getState().pendingPermission).toBeUndefined();
    void escalated.execute(escalate);
    await vi.waitFor(() => expect(escalated.store.getState().pendingPermission).toBeDefined());
  });
});

describe("GUI permission controller: the dialog shows the plane's own offer", () => {
  it("offers the widening a denial named, and only the remembered yes keeps it for the project", async () => {
    const workspace = makeTempDirSync("mokun-widen-");
    const envFile = `${workspace}/.env`;
    const store = new AgentStore();
    const scope = { store, sessionId: "widen-session" } as unknown as SessionScope;
    const widened: unknown[] = [];
    const grants = createSessionShellGrants({ onWidened: (w) => widened.push(w) });
    const denied = 'venv/bin/python manage.py shell -c "print(1)" 2>&1 | tail -5';
    grants.noteDenied({ credentialFiles: [envFile], hosts: [] }, denied);
    const seen: string[] = [];
    const middleware = createPermissionMiddleware(
      new PermissionPolicyEngine([]),
      {
        ask: (toolCall, _reason, lifecycle, context) =>
          resolveGuiPermissionAsk(scope, toolCall, lifecycle, context)
      },
      { shell_exec: "medium" },
      undefined,
      undefined,
      undefined,
      workspace,
      undefined,
      undefined,
      () => ({ osSandboxActive: true, shellAutoApprove: false, allowedCommands: [] }),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      grants
    )(async (call) => {
      seen.push(call.function.arguments);
      return "ran";
    })!;
    const check = "venv/bin/python manage.py check";
    const answer = async (always: boolean) => {
      const result = middleware({
        id: "call-check",
        type: "function",
        function: {
          name: "shell_exec",
          arguments: JSON.stringify({ command: check, escalate: true })
        }
      });
      await vi.waitFor(() => expect(store.getState().pendingPermission).toBeDefined());
      const pending = store.getState().pendingPermission!;
      expect(pending.rememberRule?.label).toBe(".env");
      const rule = always ? { rememberRule: pending.rememberRule!.rule } : {};
      pending.resolve({ allowed: true, ...rule });
      store.setState((prev) => ({ ...prev, pendingPermission: undefined }));
      return await result;
    };
    expect(await answer(false)).toContain("the user opened .env for this run only");
    expect(widened).toEqual([]);
    // The next run of it is stopped there again, so the next ask names it again.
    grants.noteDenied({ credentialFiles: [envFile], hosts: [] }, check);
    expect(await answer(true)).toContain("Ran inside the sandbox with this project's grants");
    expect(seen.map((call) => JSON.parse(call))).toEqual([{ command: check }, { command: check }]);
    expect(widened).toEqual([{ credentialFiles: [envFile], hosts: [] }]);
  });
});
