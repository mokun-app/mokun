/** A blocked unattended run is news: unread, told once, until its agent runs again. */
import { checkModelReachable } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { createAgentsHost } from "@mokun/runtime";
import { agentRunHub } from "@mokun/runtime";
import { startAgentRun } from "@mokun/runtime";
import { harness, project, saveAgent } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async (): Promise<{ ok: boolean; code?: string }> => ({ ok: true })),
  runAgentScript: vi.fn()
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(saveSessionScope).mockReset();
  vi.mocked(checkModelReachable).mockReset();
  vi.mocked(checkModelReachable).mockResolvedValue({ ok: true });
});

const schedule = { kind: "schedule" as const, every: "day" as const, at: "08:00" };

describe("a blocked run is news", () => {
  async function blockedStart(kind: "schedule" | "folder" | "external" | "manual", extra = {}) {
    const h = await harness();
    const entry = saveAgent(h, "project", {
      mode: "script",
      script: "echo hi",
      triggers: [schedule],
      ...extra
    });
    const start = () => startAgentRun(h.ctx, { entry, project: project(h), kind });
    await start();
    const inbox = await createAgentsHost(h.ctx).listAgentInbox({ filter: "all" });
    return { h, start, rows: inbox.runs ?? [], status: () => agentRunHub(h.ctx).status() };
  }

  it.each(["schedule", "folder", "external"] as const)(
    "raises the unread count and notifies for a blocked %s start",
    async (kind) => {
      const { rows, status } = await blockedStart(kind);
      expect(status().unreadCount).toBe(1);
      expect(rows).toEqual([
        expect.objectContaining({
          status: "blocked",
          hasChat: false,
          notifies: true,
          unread: true
        })
      ]);
      expect(status().recentEnds).toEqual([
        expect.objectContaining({ status: "blocked", notifies: true })
      ]);
    }
  );

  it("is silent for an agent that never notifies", async () => {
    const { rows, status } = await blockedStart("schedule", { notify: { mode: "never" } });
    expect(status().unreadCount).toBe(0);
    expect(rows).toEqual([expect.objectContaining({ notifies: false, unread: false })]);
    expect(status().recentEnds).toEqual([expect.objectContaining({ notifies: false })]);
  });

  it("is no news for a start the user made", async () => {
    const { status } = await blockedStart("manual");
    expect(status().unreadCount).toBe(0);
    expect(status().recentEnds).toBeUndefined();
  });

  it("tells an unattended block after the same one of the user's own start", async () => {
    const { h, rows } = await blockedStart("manual");
    expect(rows).toHaveLength(1);
    const entry = saveAgent(h, "project", {
      mode: "script",
      script: "echo hi",
      triggers: [schedule]
    });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    expect(agentRunHub(h.ctx).status().unreadCount).toBe(1);
  });

  it("is told once per reason until the agent runs again, skipped slots in between included", async () => {
    const { h, start, status } = await blockedStart("schedule");
    const ledger = agentRunHub(h.ctx).ledger;
    ledger.recordSkipped({
      projectRoot: h.projectRoot,
      agent: "morning",
      trigger: "schedule",
      reason: "paused"
    });
    await start();
    expect(status().recentEnds).toHaveLength(1);
    expect(status().unreadCount).toBe(1);
  });

  it("stops counting once the agent runs again", async () => {
    const h = await harness();
    vi.mocked(checkModelReachable).mockResolvedValue({ ok: false, code: "model_no_endpoint" });
    const entry = saveAgent(h, "project", { triggers: [schedule] });
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "schedule" });
    const status = () => agentRunHub(h.ctx).status();
    expect(status().unreadCount).toBe(1);

    vi.mocked(checkModelReachable).mockResolvedValue({ ok: true });
    await new Promise((resolve) => setTimeout(resolve, 2));
    await startAgentRun(h.ctx, { entry, project: project(h), kind: "manual" });
    expect(status().unreadCount).toBe(0);
    const inbox = await createAgentsHost(h.ctx).listAgentInbox({ filter: "unread" });
    expect(inbox.runs).toEqual([]);
  });
});
