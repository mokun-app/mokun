import { recordAgentTrust } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { agentPauseKey } from "./agent-catalog.js";
import { createAgentsHost } from "./agent-ipc-host.js";
import { folderPathProblem } from "./agent-folder-scan.js";
import { reapplyRunGrants } from "./agent-run-grants.js";
import { startAgentRun } from "./agent-run-launcher.js";
import { agentRunHub } from "./agent-run-hub.js";
import { scanTriggers } from "./agent-status.js";
import { harness, project, saveAgent } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  checkModelReachable: vi.fn(async () => ({ ok: true }))
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));
vi.mock("../workbench-wiring.js", () => ({ workbenchHub: () => ({ notify: vi.fn() }) }));

const daily = [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }];

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(saveSessionScope).mockReset();
});

describe("agent trust gate", () => {
  it("lists a shipped agent as untrusted and blocks its scheduled start with needs_trust", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { grants: ["Read"], triggers: daily }, false);
    const host = createAgentsHost(h.ctx);
    const [listed] = (await host.listAgents({ projectId: "proj-a" })).agents!;
    expect(listed).toMatchObject({
      trust: "untrusted",
      trustDigest: expect.stringMatching(/^sha256:/)
    });
    expect(listed!.diagnostics).toContainEqual({ code: "needs_trust", subject: "morning" });
    expect(listed!.nextRunAt).toBeUndefined();

    const out = await startAgentRun(h.ctx, {
      entry,
      project: project(h),
      kind: "schedule",
      scheduledFor: "2026-11-09T08:00:00.000Z"
    });
    expect(out).toEqual({
      status: "blocked",
      reason: "needs_trust:morning",
      problems: [{ code: "needs_trust", subject: "morning" }]
    });
    expect(openBackgroundSession).not.toHaveBeenCalled();
  });

  it("still lets the user run it by hand, with normal approvals", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { grants: ["Read"], triggers: daily }, false);
    const set = vi.spyOn(h.ctx.permissionPolicy, "setSessionRules");
    const out = await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(out.status).toBe("started");
    expect(set).toHaveBeenCalledWith("run-1", []);
  });

  it("refuses an untrusted agent started from outside, and runs a trusted one", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { grants: ["Read"], triggers: daily }, false);
    const out = await startAgentRun(h.ctx, { entry, project: project(h), kind: "external" });
    expect(out).toEqual({
      status: "blocked",
      reason: "needs_trust:morning",
      problems: [{ code: "needs_trust", subject: "morning" }]
    });
    expect(openBackgroundSession).not.toHaveBeenCalled();
    const trusted = saveAgent(h, "project", { grants: ["Read"] }, true);
    const ok = await startAgentRun(h.ctx, {
      entry: trusted,
      project: project(h),
      kind: "external"
    });
    expect(ok.status).toBe("started");
  });

  it("blocks a shipped script for every kind", async () => {
    const h = await harness();
    const entry = saveAgent(
      h,
      "project",
      { mode: "script", script: "echo hi", grants: ["Bash(echo hi)"] },
      false
    );
    const out = await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(out).toMatchObject({ status: "blocked" });
    expect((out as { reason: string }).reason).toContain("needs_trust:morning");
  });

  it("trusts exactly the reviewed digest through trustAgentDefinition, and a changed file needs it again", async () => {
    const h = await harness();
    saveAgent(h, "project", { grants: ["Read"], triggers: daily }, false);
    const host = createAgentsHost(h.ctx);
    const digest = (await host.listAgents({ projectId: "proj-a" })).agents![0]!.trustDigest!;

    expect(() =>
      host.trustAgentDefinition({ name: "morning", projectId: "proj-a", digest: "sha256:x" })
    ).toThrow(/changed since/);
    expect(
      await host.trustAgentDefinition({ name: "morning", projectId: "proj-a", digest })
    ).toEqual({
      success: true,
      trust: "trusted"
    });
    expect((await host.listAgents({ projectId: "proj-a" })).agents![0]!.trust).toBe("trusted");

    // The file gains a grant behind Mokun's back.
    saveAgent(h, "project", { grants: ["Read", "Bash(rm:*)"], triggers: daily }, false);
    expect((await host.listAgents({ projectId: "proj-a" })).agents![0]!.trust).toBe("changed");
  });

  it("records trust when the user saves through Mokun, but a single added rule does not bless the rest", async () => {
    const h = await harness();
    const host = createAgentsHost(h.ctx);
    await host.saveAgent({
      scope: "project",
      projectId: "proj-a",
      definition: {
        name: "morning",
        description: "d",
        prompt: "p",
        grants: ["Read"],
        triggers: daily
      }
    });
    expect((await host.listAgents({ projectId: "proj-a" })).agents![0]!.trust).toBe("trusted");

    saveAgent(h, "project", { grants: ["Read", "Bash(rm:*)"], triggers: daily }, false);
    await host.addAgentGrant({
      name: "morning",
      scope: "project",
      projectId: "proj-a",
      rule: "Glob"
    });
    expect((await host.listAgents({ projectId: "proj-a" })).agents![0]!.trust).toBe("changed");
  });

  it("does not hand grants to a reopened run of an untrusted agent", async () => {
    const h = await harness();
    saveAgent(h, "project", { grants: ["Read"], triggers: daily }, false);
    const set = vi.spyOn(h.ctx.permissionPolicy, "setSessionRules");
    reapplyRunGrants(
      h.ctx,
      "run-9",
      {
        origin: { agent: "morning", trigger: "schedule" },
        workspaceRoot: h.projectRoot
      },
      { status: "running" }
    );
    expect(set).toHaveBeenCalledWith("run-9", []);
  });

  it("keeps the runtime alive only for a trigger that can fire", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { triggers: daily, grants: ["Read"] }, false);
    const alive = () => scanTriggers(h.ctx).keepAlive;
    expect(alive()).toBe(false);
    recordAgentTrust(h.configDir, h.projectRoot, entry);
    expect(alive()).toBe(true);
    // Paused (globally or by the user) the tray stays so the user can resume.
    expect(scanTriggers({ ...h.ctx, settings: { agentsPaused: true } } as never).keepAlive).toBe(
      true
    );
    const hub = agentRunHub(h.ctx);
    hub.ledger.setPaused(agentPauseKey(h.projectRoot, entry), true);
    expect(scanTriggers(h.ctx, new Date(), new Map(), hub.ledger).keepAlive).toBe(true);
    expect(scanTriggers(h.ctx, new Date(), new Map(), hub.ledger).agents[0]?.paused).toBe(true);
  });

  it("two starts racing through the preflight start one run", async () => {
    const h = await harness();
    const entry = saveAgent(h, "project", { triggers: daily });
    const request = { entry, project: project(h), kind: "schedule" as const };
    const [a, b] = await Promise.all([
      startAgentRun(h.ctx, request),
      startAgentRun(h.ctx, request)
    ]);
    expect([a.status, b.status].sort()).toEqual(["deferred", "started"]);
    expect(
      agentRunHub(h.ctx)
        .ledger.runsOf(h.projectRoot, "morning")
        .filter((r) => r.status === "running")
    ).toHaveLength(1);
  });
});

describe("folder trigger paths", () => {
  it("accepts absolute folders and ~/ below home and refuses the broad ones", () => {
    const home = "/Users/me";
    expect(folderPathProblem("/Users/me/Inbox", home)).toBeUndefined();
    expect(folderPathProblem("~/Inbox", home)).toBeUndefined();
    expect(folderPathProblem("~", home)).toBe("too_broad");
    expect(folderPathProblem("/", home)).toBe("too_broad");
    expect(folderPathProblem("/Users/me", home)).toBe("too_broad");
    expect(folderPathProblem("~/../other", home)).toBe("too_broad");
    expect(folderPathProblem("Inbox", home)).toBe("not_absolute");
    expect(folderPathProblem("/etc/ssh", home)).toBe("system_folder");
    expect(folderPathProblem("/System/Library", home)).toBe("system_folder");
  });
});
