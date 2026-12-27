import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { checkModelReachable, runAgentScript } from "@mokun/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { createAgentsHost } from "@mokun/runtime";
import { agentRunHub } from "@mokun/runtime";
import { startAgentRun } from "@mokun/runtime";
import { harness, MCP_TOOL, project, saveAgent } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async (): Promise<{ ok: boolean; code?: string }> => ({ ok: true })),
  runAgentScript: vi.fn()
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(saveSessionScope).mockReset();
  vi.mocked(checkModelReachable).mockReset();
  vi.mocked(checkModelReachable).mockResolvedValue({ ok: true });
});

const schedule = { kind: "schedule" as const, every: "day" as const, at: "08:00" };

describe("preflight before an unattended start", () => {
  it("refuses a schedule start whose model does not answer, with no chat and no record: the due slot waits", async () => {
    const h = await harness();
    vi.mocked(checkModelReachable).mockResolvedValue({ ok: false, code: "model_unreachable" });
    const entry = saveAgent(h, "project", { triggers: [schedule] });
    const started = await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });

    expect(started).toMatchObject({ status: "blocked", reason: "model_unreachable:" });
    expect(h.created).toHaveLength(0);
    expect(agentRunHub(h.ctx).ledger.runsOf(h.projectRoot, "morning")).toEqual([]);
  });

  it("records a configuration problem once, however often the start is retried", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", {
      mode: "script",
      script: "echo hi",
      triggers: [schedule]
    });
    const ledger = agentRunHub(h.ctx).ledger;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const started = await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
      expect(started).toMatchObject({ status: "blocked", reason: "script_not_granted:echo hi" });
    }
    expect(ledger.runsOf(h.projectRoot, "morning")).toHaveLength(1);
  });

  it("names a missing MCP server and a missing folder, and passes once both are there", async () => {
    const h = await harness();
    h.mcpStack.connected = [];
    const gone = path.join(h.projectRoot, "gone");
    const entry = saveAgent(h, "project", {
      triggers: [{ kind: "folder", path: gone }],
      grants: [MCP_TOOL]
    });
    const blocked = await startAgentRun(h.ctx, { entry, project: project(h), kind: "folder" });
    expect(blocked).toMatchObject({
      status: "blocked",
      reason: `mcp_not_connected:linear; folder_missing:${gone}`,
      problems: [
        { code: "mcp_not_connected", subject: "linear" },
        { code: "folder_missing", subject: gone }
      ]
    });

    h.mcpStack.connected = ["Linear"];
    mkdirSync(gone);
    const started = await startAgentRun(h.ctx, { entry, project: project(h), kind: "folder" });
    expect(started.status).toBe("started");
  });

  it("records the same problem once until the definition changes", async () => {
    const h = await harness();
    const script = { mode: "script" as const, script: "echo hi", triggers: [schedule] };
    const entry = saveAgent(h, "project", script);
    const ledger = agentRunHub(h.ctx).ledger;
    const start = () => startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    await start();
    await start();
    expect(ledger.runsOf(h.projectRoot, "morning")).toHaveLength(1);

    const edited = saveAgent(h, "project", { ...script, prompt: "Something else." });
    await startAgentRun(h.ctx, { entry: edited, project: project(h), kind: "schedule" });
    expect(ledger.runsOf(h.projectRoot, "morning")).toHaveLength(2);
  });

  it("does not gate a run the user starts", async () => {
    const h = await harness();
    vi.mocked(checkModelReachable).mockResolvedValue({ ok: false, code: "model_unreachable" });
    const entry = saveAgent(h, "project");
    const started = await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(started.status).toBe("started");
  });

  it("counts a blocked run as a problem and as unread, and shows it on the agent row", async () => {
    const h = await harness();
    vi.mocked(checkModelReachable).mockResolvedValue({ ok: false, code: "model_no_endpoint" });
    const entry = saveAgent(h, "project", { triggers: [schedule] });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const host = createAgentsHost(h.ctx);
    const listed = await host.listAgents({ projectId: "proj-a" });
    expect(listed.agents?.[0]?.diagnostics).toEqual([{ code: "model_no_endpoint", subject: "" }]);
    expect(agentRunHub(h.ctx).status().unreadCount).toBe(1);
    const inbox = await host.listAgentInbox({ projectId: "proj-a", filter: "problems" });
    expect(inbox.runs?.map((r) => r.status)).toEqual(["blocked"]);
  });
});

describe("checkAgent (doctor)", () => {
  it("reports the problems and clears them from the row when the fact is fixed", async () => {
    const h = await harness();
    vi.mocked(checkModelReachable).mockResolvedValue({ ok: false, code: "model_unreachable" });
    saveAgent(h, "project", { triggers: [schedule] });
    const host = createAgentsHost(h.ctx);
    const bad = await host.checkAgent({ name: "morning", projectId: "proj-a" });
    expect(bad).toMatchObject({ success: true, ok: false });
    expect(agentRunHub(h.ctx).status().agents[0]?.diagnostics).toHaveLength(1);

    vi.mocked(checkModelReachable).mockResolvedValue({ ok: true });
    const good = await host.checkAgent({ name: "morning", projectId: "proj-a" });
    expect(good).toMatchObject({ success: true, ok: true, problems: [] });
    expect(agentRunHub(h.ctx).status().agents[0]?.diagnostics).toBeUndefined();
  });
});

describe("session: same", () => {
  it("appends every run to one chat, recorded as one ledger run", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same", triggers: [schedule] });
    const first = await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    await vi.waitFor(() => expect(h.scopes.get("run-1")?.sendComposer).toHaveBeenCalledTimes(1));
    const ledger = agentRunHub(h.ctx).ledger;
    ledger.update("run-1", { status: "completed", endedAt: 5, openedAt: 4 });

    const second = await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    expect(first).toEqual({ status: "started", sessionId: "run-1" });
    expect(second).toEqual({ status: "started", sessionId: "run-1" });
    expect(h.created).toHaveLength(1);
    await vi.waitFor(() => expect(h.scopes.get("run-1")?.sendComposer).toHaveBeenCalledTimes(2));
    expect(ledger.runsOf(h.projectRoot, "morning")).toHaveLength(1);
    expect(ledger.get("run-1")).toMatchObject({
      status: expect.stringMatching(/running|completed/)
    });
    expect(ledger.get("run-1")?.openedAt).toBeUndefined();
  });

  it("creates a new persistent chat when the old one was deleted", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same" });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    h.gone.add("run-1");
    const again = await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(again).toEqual({ status: "started", sessionId: "run-2" });
    expect(agentRunHub(h.ctx).ledger.sameChatOf(h.projectRoot, "morning")).toBe("run-2");
  });

  it("queues a manual run behind an answer in progress instead of interrupting it", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { session: "same" });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    const scope = h.scopes.get("run-1")!;
    scope.store.setState((prev) => ({ ...prev, generating: true }));
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual", extraText: "more" });
    expect(scope.sendComposer).toHaveBeenCalledTimes(1);
    expect(scope.enqueued).toHaveLength(1);
    expect(scope.enqueued[0]?.text).toContain("more");
  });

  it("keeps a chat per run for the default", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project");
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(h.created).toHaveLength(2);
  });
});

describe("deliver: [file]", () => {
  it("writes the final answer into library/agent-runs/<agent>/ once", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { deliver: ["file"] });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    const { store } = h.scopes.get("run-1")!;
    store.setState((prev) => ({
      ...prev,
      messages: [
        ...prev.messages,
        { id: "a1", role: "assistant", text: "Three tickets." } as never
      ],
      generating: false,
      lastRunOutcome: "completed"
    }));
    h.activityListeners.forEach((listener) => listener());
    await vi.waitFor(() => {
      expect(agentRunHub(h.ctx).ledger.get("run-1")?.deliveredFile).toMatch(
        /^library\/agent-runs\/morning\/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.md$/
      );
    });
    const ref = agentRunHub(h.ctx).ledger.get("run-1")!.deliveredFile!;
    expect(readFileSync(path.join(h.projectRoot, ref), "utf8")).toBe(
      "# Morning overview\n\nThree tickets.\n"
    );
  });

  it("records a failed delivery on the run and counts it as a problem", async () => {
    const h = await harness();
    mkdirSync(path.join(h.projectRoot, "library"));
    writeFileSync(path.join(h.projectRoot, "library", "agent-runs"), "in the way");
    const entry = saveAgent(h, "project", { deliver: ["file"], triggers: [schedule] });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const { store } = h.scopes.get("run-1")!;
    store.setState((prev) => ({
      ...prev,
      messages: [...prev.messages, { id: "a1", role: "assistant", text: "Done." } as never],
      generating: false,
      lastRunOutcome: "completed"
    }));
    h.activityListeners.forEach((listener) => listener());
    const ledger = agentRunHub(h.ctx).ledger;
    await vi.waitFor(() => expect(ledger.get("run-1")?.deliveryError).toBeTruthy());
    expect(ledger.get("run-1")?.deliveredFile).toBeUndefined();
    const inbox = await createAgentsHost(h.ctx).listAgentInbox({ filter: "problems" });
    expect(inbox.runs?.map((r) => r.sessionId)).toEqual(["run-1"]);
    expect(inbox.runs?.[0]?.reason).toBe(ledger.get("run-1")?.deliveryError);
  });
});

describe("mode: script", () => {
  const script = { mode: "script" as const, script: "python3 report.py" };
  const ran = (over: Partial<Awaited<ReturnType<typeof runAgentScript>>>) =>
    vi.mocked(runAgentScript).mockResolvedValue({ exitCode: 0, stdout: "", stderr: "", ...over });

  it("is blocked without a matching Bash grant, however it is started", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { ...script, grants: ["Read"] });
    const started = await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(started).toMatchObject({
      status: "blocked",
      reason: "script_not_granted:python3 report.py"
    });
    expect(runAgentScript).not.toHaveBeenCalled();
    expect(h.created).toHaveLength(0);
    const host = createAgentsHost(h.ctx);
    const refused = await host.runAgent({ name: "morning", projectId: "proj-a" });
    expect(refused).toMatchObject({
      success: false,
      error: expect.stringContaining("python3 report.py")
    });
  });

  it("passes the same grant check when started from outside the app", async () => {
    const h = await harness();
    ran({});
    const bare = saveAgent(h, "project", { ...script, grants: ["Read"] });
    const refused = await startAgentRun(h.ctx, {
      entry: bare,
      project: project(h),
      kind: "external"
    });
    expect(refused).toMatchObject({
      status: "blocked",
      reason: "script_not_granted:python3 report.py"
    });
    expect(runAgentScript).not.toHaveBeenCalled();
    expect(agentRunHub(h.ctx).ledger.runsOf(h.projectRoot, "morning")).toHaveLength(1);

    const granted = saveAgent(h, "project", { ...script, grants: ["Bash(python3 report.py)"] });
    const started = await startAgentRun(h.ctx, {
      entry: granted,
      project: project(h),
      kind: "external"
    });
    expect(started.status).toBe("started");
  });

  it("runs granted, makes no model call, shows the result as a notice and counts empty stdout as quiet", async () => {
    const h = await harness();
    ran({});
    const entry = saveAgent(h, "project", { ...script, grants: ["Bash(python3 report.py)"] });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const ledger = agentRunHub(h.ctx).ledger;
    await vi.waitFor(() => expect(ledger.get("run-1")?.status).toBe("completed"));
    expect(ledger.get("run-1")?.quiet).toBe(true);
    expect(runAgentScript).toHaveBeenCalledWith({
      command: "python3 report.py",
      cwd: h.projectRoot,
      signal: expect.any(AbortSignal)
    });
    expect(checkModelReachable).not.toHaveBeenCalled();
    const scope = h.scopes.get("run-1")!;
    expect(scope.sendComposer).not.toHaveBeenCalled();
    const rows = scope.store.getState().messages;
    expect(rows.map((m) => m.role)).toEqual(["user", "system"]);
    expect(rows[1]).toMatchObject({ noticeKind: "agent_script_result" });
    expect(rows.some((m) => m.role === "assistant")).toBe(false);
  });

  it("fails a non-zero exit with the stderr excerpt and keeps output runs loud", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { ...script, grants: ["Bash(python3 report.py)"] });
    ran({ exitCode: 2, stderr: "boom: no data\n" });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    const ledger = agentRunHub(h.ctx).ledger;
    await vi.waitFor(() => expect(ledger.get("run-1")?.status).toBe("failed"));
    expect(ledger.get("run-1")?.error).toBe("boom: no data");

    ran({ stdout: "3 rows\n" });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    await vi.waitFor(() => expect(ledger.get("run-2")?.status).toBe("completed"));
    expect(ledger.get("run-2")?.quiet).toBeUndefined();
  });
});
