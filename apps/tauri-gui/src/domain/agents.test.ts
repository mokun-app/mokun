import { describe, expect, it } from "vitest";
import { readAgentDraft } from "./agent-draft-view.js";
import {
  EMPTY_AGENTS_STATUS,
  readAgent,
  readAgentListing,
  readAgentRun,
  readAgentRuns,
  pendingOf,
  readAgentsStatus,
  readModelServing
} from "./agents.js";
import { readAgentCheck, readAgentTemplates, readChatAgentSeed } from "./agent-templates-wire.js";

describe("agents decoding", () => {
  it("reads templates and the chat seed tolerantly", () => {
    const templates = readAgentTemplates({
      success: true,
      templates: [
        {
          id: "page-watcher",
          category: "watchers",
          handle: "page-watcher",
          title: "Page watcher",
          description: "d",
          instruction: "Open the page",
          triggers: [{ kind: "schedule", every: "hour", at: "00:00", hours: 6 }, "junk"],
          tools: ["WebFetch", 3],
          grants: ["WebFetch"],
          notifyMode: "when_result",
          session: "same",
          deliver: [],
          connectors: ["linear"],
          setup: ["text"]
        },
        { id: "broken" }
      ]
    });
    expect(templates).toHaveLength(1);
    expect(templates[0]).toMatchObject({
      triggers: [{ kind: "schedule", every: "hour", hours: 6 }],
      tools: ["WebFetch"],
      session: "same",
      setup: ["text"]
    });
    expect(readAgentTemplates({ success: false })).toEqual([]);
    expect(
      readChatAgentSeed({ success: true, firstUserMessage: "hi", toolNames: ["a", 1] })
    ).toEqual({ firstUserMessage: "hi", toolNames: ["a"] });
    expect(readChatAgentSeed({ success: false })).toBeNull();
  });

  it("keeps once and cron triggers and the delivery error", () => {
    const agent = readAgent({
      name: "a",
      description: "d",
      prompt: "p",
      source: "user",
      readOnly: false,
      triggers: [
        { kind: "schedule", every: "once", at: "2026-11-10T09:15" },
        { kind: "schedule", every: "cron", cron: "0 8 * * 1-5" },
        { kind: "schedule", every: "cron" },
        { kind: "schedule", every: "once", at: "09:15" }
      ],
      doneTriggers: [0, -1, "x"]
    });
    expect(agent?.triggers).toEqual([
      { kind: "schedule", every: "once", at: "2026-11-10T09:15" },
      { kind: "schedule", every: "cron", at: "", cron: "0 8 * * 1-5" },
      { kind: "opaque", raw: { kind: "schedule", every: "cron" } },
      { kind: "opaque", raw: { kind: "schedule", every: "once", at: "09:15" } }
    ]);
    expect(agent?.doneTriggers).toEqual([0]);
    expect(
      readAgentRuns({
        success: true,
        runs: [
          {
            sessionId: "s",
            agent: "a",
            startedAt: 1,
            status: "completed",
            reasonText: "The answer could not be saved as a file: EACCES"
          }
        ]
      })?.[0]?.reasonText
    ).toBe("The answer could not be saved as a file: EACCES");
  });

  it("reads a blocked run, the persistent-chat fields and preflight diagnostics", () => {
    const runs = readAgentRuns({
      success: true,
      runs: [
        {
          sessionId: "blocked:a:1",
          agent: "a",
          trigger: "schedule",
          startedAt: 1,
          status: "blocked",
          reasonText: "The model qwen cannot be reached.",
          deliveredFile: "library/agent-runs/a/x.md"
        }
      ]
    });
    expect(runs?.[0]).toMatchObject({
      status: "blocked",
      reasonText: "The model qwen cannot be reached.",
      deliveredFile: "library/agent-runs/a/x.md"
    });
    const agent = readAgent({
      name: "a",
      description: "d",
      prompt: "p",
      source: "user",
      readOnly: false,
      session: "same",
      deliver: ["file", 1],
      mode: "script",
      script: "make report",
      diagnostics: [{ code: "folder_missing", subject: "/x", text: "No folder /x." }]
    });
    expect(agent).toMatchObject({
      session: "same",
      deliver: ["file"],
      mode: "script",
      script: "make report",
      diagnostics: [{ code: "folder_missing", subject: "/x", text: "No folder /x." }]
    });
    expect(
      readAgentsStatus({ agents: [{ name: "a", diagnostics: [{ code: "mcp_not_connected" }] }] })
        .agents[0]?.diagnostics
    ).toEqual([{ code: "mcp_not_connected", subject: "", text: "" }]);
  });

  it("reads an agent and keeps what it cannot read as opaque entries", () => {
    const agent = readAgent({
      name: "morning",
      description: "d",
      prompt: "p",
      source: "user",
      readOnly: false,
      model: { provider: "lmstudio", id: "qwen" },
      triggers: [
        { kind: "schedule", every: "week", at: "08:00", days: ["fri", "mon", "xyz"] },
        { kind: "folder", path: "/in", pattern: "*.pdf", recursive: true },
        { kind: "schedule", every: "yearly", at: "08:00" },
        { kind: "folder" },
        "junk"
      ],
      grants: ["a", 3],
      grantLabels: [{ rule: "a", label: "Read A" }, { rule: "b" }, 7],
      notify: { done: false },
      nextRunAt: "2026-11-08T07:00:00.000Z",
      lastRun: { sessionId: "s1", status: "failed", startedAt: 5 },
      waiting: true
    });
    expect(agent).toMatchObject({
      name: "morning",
      title: "morning",
      model: { provider: "lmstudio", id: "qwen" },
      grants: ["a"],
      grantLabels: [{ rule: "a", label: "Read A" }],
      notifyWritten: "never",
      waiting: true,
      lastRun: { status: "failed" }
    });
    expect(agent?.triggers).toEqual([
      { kind: "schedule", every: "week", at: "08:00", days: ["mon", "fri"] },
      { kind: "folder", path: "/in", pattern: "*.pdf", recursive: true },
      { kind: "opaque", raw: { kind: "schedule", every: "yearly", at: "08:00" } },
      { kind: "opaque", raw: { kind: "folder" } },
      { kind: "opaque", raw: "junk" }
    ]);
    expect(readAgent({ description: "no name" })).toBeNull();
  });

  it("reads a listing, null for a failure", () => {
    expect(readAgentListing({ success: false, error: "x" })).toBeNull();
    expect(
      readAgentListing({ success: true, projectId: "p1", agents: [{ name: "a" }, 1] })
    ).toEqual({
      projectId: "p1",
      agents: [expect.objectContaining({ name: "a" })]
    });
    expect(readAgentListing({ success: true, agents: [] })?.projectId).toBeNull();
  });

  it("reads the status scalar", () => {
    expect(readAgentsStatus(undefined)).toBe(EMPTY_AGENTS_STATUS);
    expect(
      readAgentsStatus({
        waiting: [
          { sessionId: "s", agent: "a", title: "A", projectId: "p", rememberRule: "r" },
          {}
        ],
        unreadCount: 3,
        paused: true,
        nextRuns: [{ agent: "a", title: "A", projectId: "p", nextRunAt: "2026-11-08T07:00:00Z" }],
        agents: [
          {
            name: "a",
            title: "A",
            projectId: "p",
            nextRunAt: "2026-11-08T07:00:00Z",
            paused: false
          },
          { name: "b", projectId: "", paused: true },
          { title: "no name" }
        ],
        keepAlive: true
      })
    ).toEqual({
      waiting: [{ sessionId: "s", agent: "a", title: "A", projectId: "p", rememberRule: "r" }],
      unreadCount: 3,
      paused: true,
      nextRuns: [{ agent: "a", title: "A", projectId: "p", nextRunAt: "2026-11-08T07:00:00Z" }],
      agents: [
        { name: "a", title: "A", projectId: "p", nextRunAt: "2026-11-08T07:00:00Z", paused: false },
        { name: "b", title: "b", projectId: "", paused: true }
      ],
      keepAlive: true,
      tray: { waiting: [], agents: [], pausedAll: false },
      triggerDiagnostics: [],
      recentEnds: []
    });
    expect(
      readAgentsStatus({
        waiting: [
          {
            sessionId: "d",
            agent: "a",
            title: "A",
            projectId: "",
            toolLabel: "Send mail",
            askId: "t1",
            dryRun: { hint: "destructive", argsSummary: "to a@example.org" }
          }
        ]
      }).waiting
    ).toEqual([
      {
        sessionId: "d",
        agent: "a",
        title: "A",
        projectId: "",
        toolLabel: "Send mail",
        askId: "t1",
        dryRun: { hint: "destructive", argsSummary: "to a@example.org" }
      }
    ]);
    expect(readAgentsStatus({ keepAlive: true })).toMatchObject({
      unreadCount: 0,
      paused: false,
      agents: []
    });
  });

  it("reads the notify mode and pause of an agent, falling back to notify.mode", () => {
    const base = { name: "a", description: "d" };
    expect(readAgent({ ...base, notifyMode: "when_result", paused: true })).toMatchObject({
      notifyMode: "when_result",
      paused: true
    });
    expect(readAgent({ ...base, notify: { mode: "never" } })).toMatchObject({
      notifyMode: "never",
      paused: false
    });
    expect(readAgent({ ...base, notifyMode: "loud" })?.notifyMode).toBe("always");
  });

  it("reads runs with quiet and inbox fields, keeping an unknown status neutral", () => {
    const runs = readAgentRuns({
      success: true,
      runs: [
        {
          sessionId: "s1",
          agent: "a",
          trigger: "schedule",
          status: "completed",
          startedAt: 5,
          quiet: true,
          notifyMode: "when_result",
          title: "A",
          projectId: "p",
          unread: false,
          problem: false
        },
        {
          sessionId: "s2",
          agent: "a",
          status: "skipped",
          startedAt: 6,
          reasonText: "Skipped."
        },
        { sessionId: "s3", agent: "a", status: "bogus", startedAt: 7 }
      ]
    });
    expect(runs).toHaveLength(3);
    expect(runs?.[0]).toMatchObject({ quiet: true, notifyMode: "when_result", unread: false });
    expect(runs?.[1]).toMatchObject({ quiet: false, reasonText: "Skipped." });
    expect(runs?.[2]).toMatchObject({ sessionId: "s3", status: "unknown" });
    expect(readAgentRuns({ success: false })).toBeNull();
  });

  it("reads a draft and drops what does not read", () => {
    const draft = readAgentDraft({
      success: true,
      draft: {
        title: "T",
        name: "",
        description: "d",
        prompt: "p",
        triggers: [{ kind: "schedule", every: "day", at: "08:00" }, { kind: "zzz" }],
        tools: ["web_fetch", 3],
        grants: ["WebFetch"],
        notifyMode: "loud"
      },
      warnings: [{ code: "name_invalid", subject: "explore" }, { nope: 1 }]
    });
    expect(draft).toMatchObject({
      title: "T",
      name: "",
      tools: ["web_fetch"],
      notifyMode: "always"
    });
    expect(draft?.triggers).toHaveLength(1);
    expect(draft?.warnings).toEqual([{ code: "name_invalid", subject: "explore" }]);
    expect(readAgentDraft({ success: false, error: "cut" })).toBeNull();
  });

  it("reads used grants of a run and the last use of a grant", () => {
    const agent = readAgent({
      name: "a",
      title: "A",
      description: "",
      prompt: "p",
      source: "project",
      readOnly: false,
      path: "/x",
      triggers: [],
      grants: ["Read"],
      grantLastUsedAt: { Read: 5, Bad: "x" }
    });
    expect(agent?.grantLastUsedAt).toEqual({ Read: 5 });
  });

  it("reads the dry-run fields of a run and the summaries and suggestions of an agent", () => {
    const runs = readAgentRuns({
      success: true,
      runs: [
        {
          sessionId: "s1",
          agent: "a",
          status: "completed",
          trigger: "test",
          startedAt: 5,
          dryRun: true,
          wouldDo: [
            {
              tool: "workspace_delete",
              label: "L",
              access: "delete",
              rule: "Delete(//x/**)",
              argsSummary: "x"
            }
          ],
          neededGrants: ["Delete(//x/**)"]
        }
      ]
    });
    expect(runs?.[0]).toMatchObject({ dryRun: true, neededGrants: ["Delete(//x/**)"] });
    expect(runs?.[0]?.wouldDo).toHaveLength(1);
    const agent = readAgent({
      name: "a",
      title: "A",
      prompt: "p",
      source: "project",
      path: "/x",
      triggers: [{ kind: "schedule", every: "day", at: "08:00", summary: "Every day at 08:00" }],
      grants: [],
      grantSuggestions: [{ rule: "WebFetch", basis: "domains", count: 3, examples: ["a.org"] }]
    });
    expect(agent?.triggerSummaries).toEqual(["Every day at 08:00"]);
    expect(agent?.grantSuggestions?.[0]).toMatchObject({ rule: "WebFetch", count: 3 });
  });

  it("reads serving slots", () => {
    expect(readModelServing({ locality: "local", slots: 2 })).toEqual({
      locality: "local",
      slots: 2,
      warn: false,
      gated: false
    });
    expect(readModelServing({ locality: "local", slots: 1, warn: true, gated: true })).toEqual({
      locality: "local",
      slots: 1,
      warn: true,
      gated: true
    });
    expect(readModelServing({ locality: "remote", slots: 0 })).toEqual({
      locality: "remote",
      slots: null,
      warn: false,
      gated: false
    });
    expect(readModelServing({ locality: "mars" })).toBeNull();
  });
});

describe("agents decoding: Ablauf", () => {
  it("reads the Ablauf a listing names and ignores an empty one", () => {
    expect(readAgent({ name: "a", workflow: "Sign in" })?.workflow).toBe("Sign in");
    expect(readAgent({ name: "a", workflow: "" })?.workflow).toBeUndefined();
    expect(readAgent({ name: "a" })?.workflow).toBeUndefined();
  });
});

describe("readAgentCheck", () => {
  it("reads the doctor's answer", () => {
    expect(
      readAgentCheck({
        success: true,
        ok: false,
        problems: [
          { code: "folder_missing", subject: "/in", text: "No folder /in." },
          { nonsense: 1 }
        ],
        checkedAt: 5
      })
    ).toEqual({
      ok: false,
      problems: [{ code: "folder_missing", subject: "/in", text: "No folder /in." }],
      checkedAt: 5
    });
    expect(readAgentCheck({ success: true, ok: true })).toEqual({ ok: true, problems: [] });
  });

  it("is null for a failure or a malformed payload", () => {
    expect(readAgentCheck({ success: false, error: "no" })).toBeNull();
    expect(readAgentCheck({ success: true })).toBeNull();
    expect(readAgentCheck(null)).toBeNull();
  });
});

describe("wire pass-through and trust", () => {
  const base = { name: "a", description: "d", prompt: "p", source: "project", readOnly: false };

  it("keeps wire order so doneTriggers and summaries point at the same entries", () => {
    const agent = readAgent({
      ...base,
      triggers: [
        { kind: "webhook", url: "x", summary: "Webhook" },
        { kind: "schedule", every: "once", at: "2026-11-10T09:15", summary: "Once" }
      ],
      doneTriggers: [1]
    });
    expect(agent?.triggers.map((trigger) => trigger.kind)).toEqual(["opaque", "schedule"]);
    expect(agent?.triggerSummaries).toEqual(["Webhook", "Once"]);
    expect(agent?.doneTriggers).toEqual([1]);
  });

  it("reads the trust state and digest, and ignores a state it does not know", () => {
    expect(readAgent({ ...base, trust: "changed", trustDigest: "abc" })).toMatchObject({
      trust: "changed",
      trustDigest: "abc"
    });
    expect(readAgent({ ...base, trust: "maybe" })?.trust).toBeUndefined();
    expect(readAgent(base)?.trust).toBeUndefined();
    expect(readAgentsStatus({ agents: [{ name: "a", trust: "untrusted" }] }).agents[0]?.trust).toBe(
      "untrusted"
    );
  });

  it("keeps the ask a waiting run is parked on", () => {
    expect(
      readAgentsStatus({ waiting: [{ sessionId: "s", agent: "a", askId: "call-1" }] }).waiting[0]
    ).toMatchObject({ askId: "call-1" });
  });

  it("reads a last run with an unknown status", () => {
    expect(
      readAgent({ ...base, lastRun: { sessionId: "s", status: "paused-by-mars", startedAt: 1 } })
        ?.lastRun
    ).toEqual({ sessionId: "s", status: "unknown", startedAt: 1 });
  });
});

describe("agents decoding: round-4 wire", () => {
  it("reads the agent's own project, skip counts and trigger diagnostics", () => {
    expect(readAgent({ name: "a", description: "d", projectId: "p9" })?.projectId).toBe("p9");
    expect(readAgent({ name: "a", description: "d" })?.projectId).toBeUndefined();
    const run = { sessionId: "s", agent: "a", startedAt: 1, status: "skipped" };
    expect(readAgentRun({ ...run, skipCount: 5 })?.skipCount).toBe(5);
    expect(readAgentRun({ ...run, skipCount: 1 })?.skipCount).toBeUndefined();
    const status = readAgentsStatus({
      triggerDiagnostics: [
        { agent: "a", title: "A", projectId: "p", message: "Folder is gone" },
        { agent: "b" },
        "junk"
      ]
    });
    expect(status.triggerDiagnostics).toEqual([
      { agent: "a", title: "A", projectId: "p", message: "Folder is gone" }
    ]);
  });
});

describe("agents decoding: pending occurrences", () => {
  const pending = {
    kind: "schedule",
    dueSince: "2026-11-13T08:00:00.000Z",
    scheduledFor: "2026-11-13T08:00:00.000Z",
    attempts: 2,
    nextAttemptAt: "2026-11-13T08:07:00.000Z",
    reasonText: "The model lan cannot be reached."
  };

  it("reads the waiting occurrences of a status entry tolerantly", () => {
    const status = readAgentsStatus({
      agents: [
        {
          name: "a",
          projectId: "p",
          pending: [
            pending,
            {
              kind: "folder",
              dueSince: pending.dueSince,
              nextAttemptAt: pending.nextAttemptAt,
              fileCount: 3
            },
            { kind: "weekly", dueSince: pending.dueSince, nextAttemptAt: pending.nextAttemptAt },
            { kind: "schedule", dueSince: "not a time", nextAttemptAt: pending.nextAttemptAt },
            "junk"
          ]
        },
        { name: "b" }
      ]
    });
    expect(status.agents[0]?.pending).toEqual([
      pending,
      {
        kind: "folder",
        dueSince: pending.dueSince,
        nextAttemptAt: pending.nextAttemptAt,
        attempts: 0,
        fileCount: 3
      }
    ]);
    expect(status.agents[1]?.pending).toBeUndefined();
  });

  it("finds what waits for an agent by handle, within the agent's project", () => {
    const status = readAgentsStatus({
      agents: [
        { name: "a", projectId: "p1", pending: [pending] },
        { name: "a", projectId: "p2" }
      ]
    });
    expect(pendingOf(status, { name: "a", projectId: "p1" })).toHaveLength(1);
    expect(pendingOf(status, { name: "a", projectId: "p2" })).toHaveLength(0);
    expect(pendingOf(status, { name: "zzz" })).toEqual([]);
  });
});

describe("agents decoding: run facts", () => {
  const row = { name: "a", title: "A", prompt: "p", source: "project" };

  it("reads didNotRun, pending and scriptGranted of a listing row, and none from an older runtime", () => {
    const agent = readAgent({
      ...row,
      didNotRun: { code: "missed", at: 1000 },
      pending: [
        {
          kind: "schedule",
          dueSince: "2026-11-13T08:00:00Z",
          nextAttemptAt: "2026-11-13T08:07:00Z"
        }
      ],
      scriptGranted: false
    });
    expect(agent).toMatchObject({
      didNotRun: { code: "missed", at: 1000 },
      scriptGranted: false
    });
    expect(agent?.pending).toHaveLength(1);
    const older = readAgent(row);
    expect(older).not.toHaveProperty("didNotRun");
    expect(older).not.toHaveProperty("scriptGranted");
    expect(older).not.toHaveProperty("pending");
  });

  it("drops a didNotRun that cannot be shown and keeps its sentence", () => {
    expect(readAgent({ ...row, didNotRun: { code: "missed" } })).not.toHaveProperty("didNotRun");
    expect(readAgent({ ...row, didNotRun: { at: 5 } })).not.toHaveProperty("didNotRun");
    expect(
      readAgent({
        ...row,
        didNotRun: { code: "model_unreachable", text: "qwen cannot be reached.", at: 5 }
      })
    ).toMatchObject({
      didNotRun: { code: "model_unreachable", text: "qwen cannot be reached.", at: 5 }
    });
  });

  it("reads hasChat of a run when the wire sends it", () => {
    const base = { sessionId: "s", agent: "a", startedAt: 1, status: "skipped" };
    expect(readAgentRun({ ...base, hasChat: false })).toMatchObject({ hasChat: false });
    expect(readAgentRun({ ...base, hasChat: true })).toMatchObject({ hasChat: true });
    expect(readAgentRun(base)).not.toHaveProperty("hasChat");
  });

  it("reads the notify mode and didNotRun of a status entry, and the run ends", () => {
    const status = readAgentsStatus({
      agents: [
        { name: "a", notifyMode: "when_result", didNotRun: { code: "lane_busy", at: 7 } },
        { name: "b", notifyMode: "sometimes" }
      ],
      recentEnds: [
        {
          sessionId: "s1",
          agent: "a",
          title: "A",
          projectId: "p",
          status: "failed",
          endedAt: 9,
          notifies: true
        },
        { sessionId: "s2", agent: "a", status: "completed", endedAt: 8 },
        { sessionId: "s3", agent: "a", status: "cancelled", endedAt: 7, notifies: true },
        { agent: "a", status: "completed", endedAt: 6 }
      ]
    });
    expect(status.agents[0]).toMatchObject({
      notifyMode: "when_result",
      didNotRun: { code: "lane_busy", at: 7 }
    });
    expect(status.agents[1]).not.toHaveProperty("notifyMode");
    expect(status.recentEnds).toEqual([
      {
        sessionId: "s1",
        agent: "a",
        title: "A",
        projectId: "p",
        status: "failed",
        endedAt: 9,
        notifies: true
      },
      {
        sessionId: "s2",
        agent: "a",
        title: "a",
        projectId: "",
        status: "completed",
        endedAt: 8,
        notifies: false
      }
    ]);
    expect(readAgentsStatus({}).recentEnds).toEqual([]);
  });

  it("prefers the listing row's pending over the status entry's", () => {
    const status = readAgentsStatus({ agents: [{ name: "a", projectId: "p" }] });
    const due = {
      kind: "schedule" as const,
      dueSince: "2026-11-13T08:00:00Z",
      attempts: 0,
      nextAttemptAt: "2026-11-13T08:07:00Z"
    };
    expect(pendingOf(status, { name: "a", projectId: "p", pending: [due] })).toEqual([due]);
  });
});
