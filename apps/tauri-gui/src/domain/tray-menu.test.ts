import { describe, expect, it } from "vitest";
import { EMPTY_AGENT_TRAY, type AgentTrayView } from "./agent-tray.js";
import { EMPTY_AGENTS_STATUS, type AgentsStatusView } from "./agents.js";
import {
  agentRunId,
  buildTrayModel,
  runOpenId,
  trayPayloadKey,
  trayRetryDelay,
  type TrayText
} from "./tray-menu.js";

const text: TrayText = {
  tooltip: () => "Mokun",
  tooltipWaiting: (count) => `Mokun (${count} waiting)`,
  open: () => "Open Mokun",
  quit: () => "Quit Mokun",
  waitingHeader: () => "Waiting for you",
  waitingItem: (title) => `${title}: open chat`,
  waitingRow: (title, label) => `${title}: ${label}`,
  agentsHeader: () => "Agents",
  agentRow: (title, when) => `${title} - ${when}`,
  runNow: () => "Run now",
  pauseAll: () => "Pause all agents",
  resumeAll: () => "Resume all agents",
  agentPaused: (title) => `${title} - paused`,
  agentNeedsTrust: (title) => `${title} - needs trust`,
  agentPending: (title, time) => `${title} - due since ${time}`,
  agentDidNotRun: (title, line) => `${title} - ${line}`,
  agentCheck: () => "Check",
  backgroundReason: () => "reason",
  noticeTitle: () => "Mokun keeps running",
  noticeBody: () => "body"
};

const withTray = (tray: Partial<AgentTrayView>, rest: Partial<AgentsStatusView> = {}) => ({
  ...EMPTY_AGENTS_STATUS,
  ...rest,
  tray: { ...EMPTY_AGENT_TRAY, ...tray }
});

const status: AgentsStatusView = withTray(
  {
    waiting: [
      { sessionId: "s1", title: "Morning digest", projectId: "p1", label: "Digest needs you" },
      { sessionId: "s2", title: "Files", projectId: "", label: "" }
    ],
    agents: [
      {
        name: "digest",
        title: "Morning digest",
        projectId: "p1",
        paused: false,
        nextRunText: "Tomorrow 8:00 AM"
      }
    ]
  },
  { keepAlive: true }
);

describe("buildTrayModel: agents that are due", () => {
  const tray = {
    agents: [
      { name: "digest", title: "Digest", projectId: "p1", paused: false, nextRunText: "8:00" },
      { name: "notes", title: "Notes", projectId: "p1", paused: true, nextRunText: "9:00" }
    ]
  };
  const pending = [
    {
      kind: "schedule" as const,
      dueSince: new Date(2026, 10, 13, 8, 0).toISOString(),
      attempts: 1,
      nextAttemptAt: new Date(2026, 10, 13, 8, 7).toISOString()
    }
  ];
  const agents = ["digest", "notes"].map((name) => ({
    name,
    title: name,
    projectId: "p1",
    paused: false,
    pending
  }));

  it("says since when an agent waits to start, instead of its next run", () => {
    const { payload } = buildTrayModel(withTray(tray, { agents }), text);
    expect(payload.items[1]).toMatchObject({ text: expect.stringMatching(/^Digest - due since /) });
  });

  it("keeps the paused word for a paused agent", () => {
    const { payload } = buildTrayModel(withTray(tray, { agents }), text);
    expect(payload.items[2]).toMatchObject({ text: "Notes - paused" });
  });
});

describe("buildTrayModel: occurrences that did not run", () => {
  const at = new Date(2026, 10, 13, 8, 0).getTime();
  const tray = {
    agents: [
      { name: "digest", title: "Digest", projectId: "p1", paused: false, nextRunText: "9:00" },
      {
        name: "bg",
        title: "Background",
        projectId: "p2",
        paused: false,
        nextRunText: "9:00",
        background: true
      }
    ]
  };
  const entry = (name: string, extra: object) => ({
    name,
    title: name,
    projectId: name === "bg" ? "p2" : "p1",
    paused: false,
    ...extra
  });

  it("words the occurrence and offers the check, for an agent the status lists", () => {
    const agents = [
      entry("digest", { didNotRun: { code: "missed", text: "Mokun was not running.", at } }),
      entry("bg", {})
    ];
    const { payload, actions } = buildTrayModel(withTray(tray, { agents }), text);
    const row = payload.items[1];
    expect(row).toMatchObject({
      kind: "submenu",
      text: expect.stringMatching(/^Digest - Did not run at .*Mokun was not running\./)
    });
    if (row?.kind !== "submenu") throw new Error("expected a submenu");
    expect(row.children.map((child) => (child.kind === "item" ? child.text : ""))).toEqual([
      "Run now",
      "Check"
    ]);
    expect(actions.get((row.children[1] as { id: string }).id)).toEqual({
      kind: "openAgentCheck",
      name: "digest",
      projectId: "p1"
    });
  });

  it("lets a due occurrence win, and gives a row of the background runtime no check", () => {
    const due = {
      kind: "schedule" as const,
      dueSince: new Date(2026, 10, 13, 8, 0).toISOString(),
      attempts: 0,
      nextAttemptAt: new Date(2026, 10, 13, 8, 7).toISOString()
    };
    const agents = [
      entry("digest", { didNotRun: { code: "missed", text: "Missed.", at }, pending: [due] }),
      entry("bg", { didNotRun: { code: "lane_busy", text: "Busy.", at } })
    ];
    const { payload } = buildTrayModel(withTray(tray, { agents }), text);
    expect(payload.items[1]).toMatchObject({ text: expect.stringMatching(/^Digest - due since /) });
    expect(payload.items[2]).toMatchObject({
      text: expect.stringMatching(/^Background - Did not run/),
      children: [{ text: "Run now" }]
    });
  });
});

describe("buildTrayModel", () => {
  it("keeps the background runtime on a waiting row, so a click never opens its chat", () => {
    const { actions } = buildTrayModel(
      withTray({
        waiting: [{ sessionId: "bg", title: "Mail", projectId: "", label: "", background: true }]
      }),
      text
    );
    expect(actions.get(runOpenId("bg"))).toMatchObject({ kind: "openRun", background: true });
  });

  it("maps the runtime's tray: waiting runs, then agents with a Run now child", () => {
    const { payload, actions } = buildTrayModel(status, text);
    expect(payload.keepAlive).toBe(true);
    expect(payload.attention).toBe(true);
    expect(payload.tooltip).toBe("Mokun (2 waiting)");
    expect(payload.openLabel).toBe("Open Mokun");
    expect(payload.quitLabel).toBe("Quit Mokun");
    expect(payload.items.map((item) => item.kind)).toEqual([
      "header",
      "item",
      "item",
      "separator",
      "header",
      "submenu",
      "separator",
      "item"
    ]);
    expect(payload.items[1]).toMatchObject({ text: "Morning digest: Digest needs you" });
    expect(payload.items[2]).toMatchObject({ text: "Files: open chat" });
    expect(payload.items[5]).toMatchObject({
      kind: "submenu",
      text: "Morning digest - Tomorrow 8:00 AM",
      children: [{ kind: "item", id: agentRunId("p1", "digest"), text: "Run now" }]
    });
    expect(actions.get(runOpenId("s1"))).toEqual({
      kind: "openRun",
      sessionId: "s1",
      projectId: "p1",
      background: false
    });
    expect(actions.get(runOpenId("s2"))).toEqual({
      kind: "openRun",
      sessionId: "s2",
      projectId: null,
      background: false
    });
    expect(actions.get(agentRunId("p1", "digest"))).toEqual({
      kind: "runAgent",
      name: "digest",
      projectId: "p1",
      background: false
    });
  });

  it("names ids after what they act on, so a reordered menu still hits the same target", () => {
    const first = buildTrayModel(status, text);
    const reordered = buildTrayModel(
      withTray({ ...status.tray, waiting: [...status.tray.waiting].reverse() }),
      text
    );
    expect(reordered.actions.get(runOpenId("s1"))).toEqual(first.actions.get(runOpenId("s1")));
    expect(agentRunId("p/1", "a:b")).not.toBe(agentRunId("p", "1/a:b"));
    expect(agentRunId("p1", "digest")).not.toBe(agentRunId("p2", "digest"));
  });

  it("is plain and keep-alive off for an empty status", () => {
    const { payload, actions } = buildTrayModel(EMPTY_AGENTS_STATUS, text);
    expect(payload).toMatchObject({
      keepAlive: false,
      attention: false,
      tooltip: "Mokun",
      items: []
    });
    expect(actions.size).toBe(0);
  });

  it("caps each section", () => {
    const many = withTray({
      agents: Array.from({ length: 25 }, (_, n) => ({
        name: `a${n}`,
        title: `A${n}`,
        projectId: "",
        paused: false
      }))
    });
    const { payload } = buildTrayModel(many, text);
    expect(payload.items.filter((item) => item.kind === "submenu")).toHaveLength(10);
  });

  it("lists every agent with Run now, titled alone when it has no next run", () => {
    const { payload, actions } = buildTrayModel(
      withTray({
        agents: [
          { name: "digest", title: "Morning digest", projectId: "p1", paused: false },
          { name: "notes", title: "Notes", projectId: "", paused: true }
        ]
      }),
      text
    );
    expect(payload.items[1]).toMatchObject({ text: "Morning digest" });
    expect(payload.items[2]).toMatchObject({
      text: "Notes - paused",
      children: [{ id: agentRunId("", "notes") }]
    });
    expect(actions.get(agentRunId("", "notes"))).toEqual({
      kind: "runAgent",
      name: "notes",
      projectId: null,
      background: false
    });
  });

  it("offers Pause all, and Resume all with every agent marked paused while the pause is on", () => {
    const agents = [
      {
        name: "digest",
        title: "Digest",
        projectId: "",
        paused: false,
        nextRunText: "Tomorrow 8:00 AM"
      }
    ];
    const running = buildTrayModel(withTray({ agents }), text);
    expect(running.payload.items.at(-1)).toMatchObject({
      id: "agents-pause",
      text: "Pause all agents"
    });
    expect(running.actions.get("agents-pause")).toEqual({
      kind: "setPaused",
      paused: true,
      background: false
    });

    const paused = buildTrayModel(withTray({ pausedAll: true, agents }), text);
    expect(paused.payload.paused).toBe(true);
    expect(paused.payload.items[1]).toMatchObject({ text: "Digest - paused" });
    expect(paused.payload.items.at(-1)).toMatchObject({ text: "Resume all agents" });
    expect(paused.actions.get("agents-pause")).toEqual({
      kind: "setPaused",
      paused: false,
      background: false
    });
  });

  it("keys equal payloads equally", () => {
    expect(trayPayloadKey(buildTrayModel(status, text).payload)).toBe(
      trayPayloadKey(buildTrayModel(status, text).payload)
    );
  });
});

describe("buildTrayModel background rows and trust", () => {
  it("routes a background row's actions to its runtime and marks an agent that needs trust", () => {
    const { payload, actions } = buildTrayModel(
      withTray({
        agents: [
          { name: "a", title: "Mail", projectId: "", paused: false, background: true },
          { name: "b", title: "Notes", projectId: "", paused: false, needsTrust: true }
        ],
        backgroundAgents: true
      }),
      text
    );
    expect(payload.items[2]).toMatchObject({ text: "Notes - needs trust" });
    expect(actions.get(agentRunId("", "a"))).toMatchObject({ background: true });
    expect(actions.get(agentRunId("", "b"))).toMatchObject({ background: false });
    expect(actions.get("agents-pause")).toMatchObject({ background: true });
  });
});

describe("trayRetryDelay", () => {
  it("doubles from a second and stops at half a minute", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(trayRetryDelay)).toEqual([
      1000, 2000, 4000, 8000, 16_000, 30_000, 30_000
    ]);
    expect(trayRetryDelay(0)).toBe(1000);
  });
});

describe("buildTrayModel pause", () => {
  it("tells the shell about a global pause and keeps Resume in the menu", () => {
    const { payload, actions } = buildTrayModel(
      withTray({ pausedAll: true }, { keepAlive: false }),
      text
    );
    expect(payload).toMatchObject({ paused: true, keepAlive: false, attention: false });
    expect(payload.items).toEqual([
      { kind: "item", id: "agents-pause", text: "Resume all agents" }
    ]);
    expect(actions.get("agents-pause")).toEqual({
      kind: "setPaused",
      paused: false,
      background: false
    });
  });

  it("does not report a pause that is not on", () => {
    expect(buildTrayModel(status, text).payload.paused).toBe(false);
  });
});
