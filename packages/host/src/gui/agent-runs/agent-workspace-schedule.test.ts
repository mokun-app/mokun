import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import {
  defaultSettings,
  loadAgentCatalog,
  recordAgentTrust,
  saveAgentDefinition,
  saveSession,
  writeSessionPullRequestCare
} from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import { agentPauseKey } from "@mokun/runtime";
import { AgentRunLedger } from "@mokun/runtime";
import { createAgentsHost } from "@mokun/runtime";
import { harness } from "./agent-runs-test-harness.js";
import { listScheduledWorkspaces } from "@mokun/runtime";

vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));

const NOW = new Date("2026-11-07T10:00:00Z");

function writeAgent(
  configDir: string,
  root: string,
  name: string,
  extra: object,
  trusted = true
): void {
  saveAgentDefinition({ workspaceRoot: root, configDir }, "project", {
    name,
    description: name,
    prompt: "Do it",
    ...extra
  });
  const entry = loadAgentCatalog({ workspaceRoot: root, configDir }).agents.find(
    (agent) => agent.name === name
  );
  if (trusted && entry) recordAgentTrust(configDir, root, entry);
}

const daily = { triggers: [{ kind: "schedule" as const, every: "day" as const, at: "08:00" }] };

describe("listScheduledWorkspaces", () => {
  it("lists a workspace with a schedule trigger and its next run; skips ones without", async () => {
    const h = await harness();
    const withSchedule = await makeTempDir("mokun-ws-a-");
    const mentionOnly = await makeTempDir("mokun-ws-b-");
    writeAgent(h.configDir, withSchedule, "morning", daily);
    writeAgent(h.configDir, mentionOnly, "manual", {});
    const found = listScheduledWorkspaces(h.ctx, [withSchedule, mentionOnly], NOW).workspaces;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ path: withSchedule, keepAlive: true });
    expect(found[0]!.nextRunAt).toBeDefined();
  });

  it("keeps a workspace alive for paused agents and under a global pause, not for untrusted ones", async () => {
    const h = await harness();
    const paused = await makeTempDir("mokun-ws-c-");
    const cloned = await makeTempDir("mokun-ws-c2-");
    writeAgent(h.configDir, paused, "sleeper", daily);
    new AgentRunLedger(h.configDir).setPaused(
      agentPauseKey(paused, { name: "sleeper", source: "project" }),
      true
    );
    writeAgent(h.configDir, cloned, "shipped", daily, false);
    const found = listScheduledWorkspaces(h.ctx, [paused, cloned], NOW).workspaces;
    // Same predicate as the status: the user must be able to resume; a paused agent shows no next run.
    expect(found).toEqual([{ path: paused, keepAlive: true }]);

    const live = await makeTempDir("mokun-ws-c3-");
    writeAgent(h.configDir, live, "morning", daily);
    const pausedCtx = { ...h.ctx, settings: { ...h.ctx.settings, agentsPaused: true } };
    expect(listScheduledWorkspaces(pausedCtx, [live], NOW).workspaces).toHaveLength(1);
  });

  it("plans which workspaces keep a runtime for the given slots, most recent first", async () => {
    const h = await harness();
    const roots = [await makeTempDir("mokun-ws-p1-"), await makeTempDir("mokun-ws-p2-")];
    const quiet = await makeTempDir("mokun-ws-p3-");
    const third = await makeTempDir("mokun-ws-p4-");
    for (const [i, root] of [roots[0]!, roots[1]!, third].entries()) {
      writeAgent(h.configDir, root, `a${i}`, daily);
    }
    const { plan } = listScheduledWorkspaces(h.ctx, [roots[1]!, quiet, roots[0]!, third], NOW, 2);
    expect(plan).toEqual({ keep: [roots[1], roots[0]], dropped: [third] });
    expect(listScheduledWorkspaces(h.ctx, [roots[0]!, roots[1]!], NOW).plan.dropped).toEqual([]);
  });

  it("ignores relative, missing and duplicate paths and non-strings", async () => {
    const h = await harness();
    const root = await makeTempDir("mokun-ws-d-");
    writeAgent(h.configDir, root, "morning", daily);
    const found = listScheduledWorkspaces(
      h.ctx,
      ["relative/dir", path.join(root, "missing"), root, `${root}/`, 7, null],
      NOW
    ).workspaces;
    expect(found.map((w) => w.path)).toEqual([root]);
  });

  it("keeps a workspace alive while a chat of it looks after a pull request", async () => {
    const h = await harness();
    const root = await makeTempDir("mokun-ws-pr-");
    saveSession("session_ws_pr", { messages: [] }, defaultSettings, root);
    expect(listScheduledWorkspaces(h.ctx, [root], NOW).plan.keep).toEqual([]);
    expect(writeSessionPullRequestCare("session_ws_pr", "{}")).toBe(true);
    expect(listScheduledWorkspaces(h.ctx, [root], NOW).plan.keep).toEqual([root]);
  });

  it("answers through the agents host", async () => {
    const h = await harness();
    const root = await makeTempDir("mokun-ws-e-");
    writeAgent(h.configDir, root, "morning", daily);
    const result = await createAgentsHost(h.ctx).listScheduledWorkspaces({ paths: [root] });
    expect(result.success).toBe(true);
    expect(result.workspaces.map((w) => w.path)).toEqual([root]);
    expect(result.plan.keep).toEqual([root]);
  });
});
