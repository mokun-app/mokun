// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { AgentsCommands } from "../../app/use-agents-commands.js";
import type { TriggerPreviewView } from "../../domain/agent-dry-run.js";
import { EMPTY_GRANT_SECTIONS, type GrantChange } from "../../domain/agent-grant-sections.js";
import {
  EMPTY_AGENTS_STATUS,
  type AgentRunView,
  type AgentTrigger,
  type AgentView
} from "../../domain/agents.js";
import { type AgentTemplateView } from "../../domain/agent-templates-wire.js";
import type { AgentsRequest } from "../../application/chat-destination.js";
import { AgentsPage } from "./AgentsPage.js";
import { useAgentsWorkspace } from "./use-agents-workspace.js";

const morning: AgentView = {
  name: "morning",
  title: "Morning overview",
  description: "Summarize tickets",
  prompt: "Summarize my tickets by priority.",
  source: "project",
  readOnly: false,
  tools: [],
  triggers: [{ kind: "schedule", every: "weekday", at: "08:00" }],
  triggerSummaries: ["Weekdays at 8:00 AM"],
  grants: ["mcp__linear__list_issues"],
  nextRunAt: new Date(Date.now() + 3_600_000).toISOString(),
  notifyMode: "always",
  grantLabels: [],
  paused: false,
  waiting: false,
  status: "idle",
  statusLabel: "Not run yet"
};

const invoices: AgentTemplateView = {
  id: "invoice-sorter",
  category: "documents",
  handle: "invoice-sorter",
  title: "Invoice sorter",
  description: "Sorts new invoices into folders.",
  instruction: "Sort each new invoice by sender.",
  triggers: [{ kind: "folder", path: "~/Downloads", pattern: "*.pdf" }],
  tools: ["Read", "Write"],
  grants: ["Read", "Write"],
  notifyMode: "when_result",
  session: "new",
  deliver: [],
  connectors: [],
  setup: ["folder"]
};

const briefing: AgentTemplateView = {
  ...invoices,
  id: "morning-briefing",
  category: "work",
  handle: "morning",
  title: "Morning briefing",
  description: "What happened overnight.",
  instruction: "Brief me every morning.",
  triggers: [{ kind: "schedule", every: "weekday", at: "08:00" }],
  connectors: ["todoist"],
  setup: []
};

const rowOf = (rule: string) => ({
  rowId: rule,
  rules: [rule],
  unused: false,
  restore: { kind: "addRules" as const, rules: [rule] }
});

const sectionsOf = (grants: readonly string[], label: (rule: string) => string) => ({
  ...EMPTY_GRANT_SECTIONS,
  commands: grants
    .filter((rule) => rule.startsWith("Bash("))
    .map((rule) => ({ ...rowOf(rule), command: rule.slice(5, -1), pattern: false })),
  other: grants
    .filter((rule) => !rule.startsWith("Bash("))
    .map((rule) => ({ ...rowOf(rule), rule, label: label(rule) }))
});

/** A scripted runtime: a command rule is a command row, every other rule an "other" row. */
const describing =
  (label: (rule: string) => string = (rule) => rule) =>
  async (grants: readonly string[], saved?: readonly string[]) => ({
    summary: "Can read files.",
    items: [],
    sections: sectionsOf(grants, label),
    ...(saved
      ? {
          diff: {
            added: new Set(grants.filter((rule) => !saved.includes(rule))),
            changed: new Set<string>(),
            removed: sectionsOf(
              saved.filter((rule) => !grants.includes(rule)),
              label
            )
          }
        }
      : {})
  });

/** A scripted runtime: it words every trigger (the client holds no wording of its own). */
function wording(trigger: AgentTrigger): string {
  if (trigger.kind === "folder") {
    return trigger.pattern
      ? `New ${trigger.pattern} files in ${trigger.path}`
      : `New files in ${trigger.path}`;
  }
  if (trigger.kind !== "schedule") return "A trigger this version cannot edit";
  switch (trigger.every) {
    case "cron":
      return trigger.cron ?? "";
    case "once":
      return `Once on ${trigger.at}`;
    case "hour":
      return "Every hour";
    case "day":
      return `Every day at ${trigger.at}`;
    case "weekday":
      return `Weekdays at ${trigger.at}`;
    default:
      return `${(trigger.days ?? []).join(", ").replace("fri", "Friday")} at ${trigger.at}`;
  }
}

async function previewFor(trigger: AgentTrigger): Promise<TriggerPreviewView | null> {
  if (trigger.kind === "schedule" && trigger.cron?.startsWith("61")) {
    return { valid: false, error: "Minute 61 is out of range.", summary: "", next: [] };
  }
  const checked =
    trigger.kind === "schedule" && (trigger.every === "cron" || trigger.every === "once");
  return {
    valid: true,
    summary: wording(trigger),
    next: checked ? ["2099-01-01T08:00:00.000Z"] : []
  };
}

function commands(overrides: Partial<AgentsCommands> = {}): AgentsCommands {
  return {
    listing: { projectId: "p1", agents: [morning] },
    loading: false,
    error: null,
    status: EMPTY_AGENTS_STATUS,
    codeInFront: false,
    homes: null,
    onRetry: vi.fn(),
    onSave: vi.fn().mockResolvedValue(null),
    onDelete: vi.fn().mockResolvedValue(null),
    onTestRun: vi.fn().mockResolvedValue(null),
    onSaveAndRun: vi.fn().mockResolvedValue(null),
    onRunSaved: vi.fn().mockResolvedValue(null),
    onRunNow: vi.fn().mockResolvedValue(null),
    onAnswerWaiting: vi.fn().mockResolvedValue(null),
    onOpenRun: vi.fn().mockResolvedValue(null),
    servingFor: vi.fn().mockResolvedValue({ locality: "local", slots: 1, warn: true, gated: true }),
    thinkingFor: vi.fn().mockResolvedValue({
      levels: [
        { id: "off", label: "Off" },
        { id: "high", label: "High" }
      ],
      defaultLevelId: "off"
    }),
    inbox: {
      filter: "all",
      scope: "all",
      canNarrow: false,
      onScope: vi.fn(),
      runs: [],
      error: null,
      onFilter: vi.fn()
    },
    onOpenInboxRun: vi.fn().mockResolvedValue(null),
    loadRuns: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    onSetPaused: vi.fn().mockResolvedValue(null),
    onSetAllPaused: vi.fn().mockResolvedValue(null),
    templates: {
      list: [invoices, briefing],
      connectors: new Map([["todoist", { title: "Todoist", connected: false }]])
    },
    onCheck: vi.fn().mockResolvedValue({ ok: true, value: { ok: true, problems: [] } }),
    onOpenLibrary: vi.fn(),
    onOpenConnectors: vi.fn(),
    onDryRun: vi.fn().mockResolvedValue({ ok: true, value: "dry-1" }),
    onCreateAndSimulate: vi.fn().mockResolvedValue(null),
    trustReview: null,
    clearTrustReview: vi.fn(),
    keepAliveSkipped: 0,
    keepAliveFailed: 0,
    onTrust: vi.fn().mockResolvedValue(null),
    linkConsent: { allowed: () => false, revoke: vi.fn() },
    editor: {
      listSkills: vi.fn(async () => []),
      listFlows: vi.fn(async () => []),
      describeGrants: vi.fn(describing()),
      // A scripted runtime: edits are the plain list changes.
      editGrants: vi.fn(async (grants: readonly string[], change: GrantChange) =>
        change.kind === "removeRule"
          ? grants.filter((rule) => rule !== change.rule)
          : change.kind === "addRules"
            ? [...new Set([...grants, ...change.rules])]
            : change.kind === "command" && change.add
              ? [...grants, `Bash(${change.text})`]
              : [...grants]
      ),
      previewTrigger: vi.fn(previewFor),
      draftFromText: vi.fn().mockResolvedValue(null),
      // A scripted runtime: a free ASCII handle for any title; "morning" is taken, "-…" refused.
      suggestName: vi.fn(async (title: string, handle?: string) => {
        if (handle?.toLowerCase() === "morning") {
          return { name: "morning-2", valid: false, reason: "That handle exists already." };
        }
        if (handle?.startsWith("-")) {
          return { name: "x", valid: false, reason: "Letters and digits only." };
        }
        const name = handle ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        return { name, valid: true, reason: null };
      })
    },
    onReload: vi.fn().mockResolvedValue(null),
    ...overrides
  };
}

/** Save waits for the runtime's answer on a typed or pre-filled handle. */
async function clickSave(): Promise<void> {
  const save = (): HTMLButtonElement => screen.getByRole("button", { name: "Save" });
  await waitFor(() => expect(save().disabled).toBe(false));
  fireEvent.click(save());
}

function renderPage(overrides: Partial<AgentsCommands> = {}, request?: AgentsRequest) {
  const c = commands(overrides);
  const onPickFolder = vi.fn().mockResolvedValue("/home/me/Inbox");
  render(
    <AgentsPage
      mode="light"
      commands={c}
      modelOptions={[{ provider: "lmstudio", model: "qwen" }]}
      appDefaultModel={{ provider: "lmstudio", id: "qwen" }}
      onPickFolder={onPickFolder}
      request={request}
    />
  );
  return { c, onPickFolder };
}

describe("AgentsPage overview", () => {
  it("lists agents with trigger summary, state and next run", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Automations", level: 1 })).toBeDefined();
    expect(screen.getByText("Morning overview")).toBeDefined();
    expect(screen.getByText("@morning")).toBeDefined();
    expect(screen.getByText(/^Weekdays at /)).toBeDefined();
    expect(screen.getByText("Not run yet")).toBeDefined();
    expect(screen.getByText(/^Next: /)).toBeDefined();
  });

  it("shows the empty state and the load error with Retry", () => {
    const { c } = renderPage({ listing: { projectId: "p1", agents: [] } });
    expect(screen.getByText("No automations yet")).toBeDefined();
    expect(c.onRetry).not.toHaveBeenCalled();
  });

  it("offers Retry when the first load failed", () => {
    const { c } = renderPage({ listing: null, error: "offline" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(c.onRetry).toHaveBeenCalled();
  });

  it("runs an agent now", () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Run Morning overview now" }));
    expect(c.onRunNow).toHaveBeenCalledWith(morning);
  });

  it("shows a failed Run now under its own row, with Retry", async () => {
    const onRunNow = vi.fn().mockResolvedValueOnce("No model is set up.").mockResolvedValue(null);
    renderPage({
      onRunNow,
      listing: { projectId: "p1", agents: [morning, { ...morning, name: "other", title: "Other" }] }
    });
    fireEvent.click(screen.getByRole("button", { name: "Run Other now" }));
    const message = await screen.findByText("No model is set up.");
    expect(message.closest("li")?.textContent).toContain("Other");
    expect(message.closest("li")?.textContent).not.toContain("Morning overview");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(onRunNow).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("No model is set up.")).toBeNull());
  });

  it("says since when an agent waits to start, on its row and in its editor", () => {
    const pending = [
      {
        kind: "schedule" as const,
        dueSince: new Date(2026, 10, 13, 8, 0).toISOString(),
        attempts: 1,
        nextAttemptAt: new Date(2026, 10, 13, 8, 7).toISOString(),
        reasonText: "The model lan cannot be reached."
      }
    ];
    renderPage({
      status: {
        ...EMPTY_AGENTS_STATUS,
        agents: [
          { name: "morning", title: "Morning overview", projectId: "p1", paused: false, pending }
        ]
      }
    });
    expect(
      screen.getByText(/^Due since .* The model lan cannot be reached\. · next try /)
    ).toBeDefined();
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getByText(/^Due since /)).toBeDefined();
  });

  it("answers a waiting run: only this time, always allow, end run", async () => {
    const waiting = {
      sessionId: "w1",
      agent: "morning",
      title: "Morning overview",
      projectId: "p1",
      toolName: "mcp__notion__create_page",
      rememberRule: "mcp__notion__create_page"
    };
    const { c } = renderPage({
      status: { ...EMPTY_AGENTS_STATUS, waiting: [waiting], keepAlive: true }
    });
    const section = screen.getByRole("region", { name: "Waiting for you" });
    expect(
      within(section).getByText(/Morning overview wants to use mcp__notion__create_page/)
    ).toBeDefined();
    fireEvent.click(within(section).getByRole("button", { name: "Only this time" }));
    await waitFor(() => expect(c.onAnswerWaiting).toHaveBeenCalledWith(waiting, "once"));
    fireEvent.click(within(section).getByRole("button", { name: "Always allow" }));
    await waitFor(() => expect(c.onAnswerWaiting).toHaveBeenCalledWith(waiting, "always"));
    fireEvent.click(within(section).getByRole("button", { name: "End run" }));
    await waitFor(() => expect(c.onAnswerWaiting).toHaveBeenCalledWith(waiting, "end"));
  });

  it("words a dry run's question with two answers and no Always allow or End run", async () => {
    const waiting = {
      sessionId: "w2",
      agent: "morning",
      title: "Morning overview",
      projectId: "p1",
      toolName: "mcp_notion_create_page",
      toolLabel: "Create a Notion page",
      dryRun: { hint: "destructive" as const, argsSummary: "title: Plan" }
    };
    const { c } = renderPage({
      status: { ...EMPTY_AGENTS_STATUS, waiting: [waiting], keepAlive: true }
    });
    const section = screen.getByRole("region", { name: "Waiting for you" });
    expect(
      within(section).getByText("Simulation: run Create a Notion page for real?")
    ).toBeDefined();
    expect(within(section).getByText("The connector says it deletes or overwrites.")).toBeDefined();
    expect(within(section).getByText("title: Plan")).toBeDefined();
    expect(within(section).queryByRole("button", { name: "Always allow" })).toBeNull();
    expect(within(section).queryByRole("button", { name: "End run" })).toBeNull();
    fireEvent.click(within(section).getByRole("button", { name: "Run for real" }));
    await waitFor(() => expect(c.onAnswerWaiting).toHaveBeenCalledWith(waiting, "once"));
    fireEvent.click(within(section).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(c.onAnswerWaiting).toHaveBeenCalledWith(waiting, "skip"));
  });

  it("offers no Always allow when the runtime gives no rule", () => {
    renderPage({
      status: {
        ...EMPTY_AGENTS_STATUS,
        waiting: [{ sessionId: "w1", agent: "morning", title: "Morning", projectId: "p1" }]
      }
    });
    expect(screen.queryByRole("button", { name: "Always allow" })).toBeNull();
  });

  it("offers the same triggers in the Code tab", () => {
    renderPage({ codeInFront: true });
    expect(screen.getByRole("radio", { name: "Every day at 8:00" })).toBeDefined();
    expect(
      screen.getByText(
        "An automation is started by you, a schedule, a folder or a pull request. Every run is its own chat."
      )
    ).toBeDefined();
    expect(screen.getAllByText(/^Weekdays at /).length).toBeGreaterThan(0);
  });
});

const finished: AgentRunView = {
  sessionId: "r1",
  agent: "morning",
  trigger: "schedule",
  status: "completed",
  startedAt: Date.now() - 60_000,
  endedAt: Date.now() - 20_000,
  quiet: false,
  title: "Morning overview",
  projectId: "p1",
  unread: true,
  problem: false
};

describe("results inbox", () => {
  it("lists runs with an unread dot and opens the run chat", () => {
    const { c } = renderPage({
      inbox: {
        filter: "all",
        scope: "all",
        canNarrow: false,
        onScope: vi.fn(),
        runs: [
          finished,
          {
            ...finished,
            sessionId: "r2",
            unread: false,
            status: "failed",
            problem: true,
            reasonText: "Folder missing"
          }
        ],
        error: null,
        onFilter: vi.fn()
      }
    });
    const section = screen.getByRole("region", { name: "Results" });
    expect(within(section).getAllByRole("img", { name: "Unread" })).toHaveLength(1);
    expect(within(section).getByText("Done")).toBeDefined();
    expect(within(section).getByText(/Folder missing/)).toBeDefined();
    fireEvent.click(
      within(section).getAllByRole("button", { name: "Open Morning overview" })[0] as HTMLElement
    );
    expect(c.onOpenInboxRun).toHaveBeenCalledWith(finished);
  });

  it("switches the filter and words an empty one", () => {
    const onFilter = vi.fn();
    renderPage({
      inbox: {
        filter: "unread",
        scope: "all",
        canNarrow: false,
        onScope: vi.fn(),
        runs: [],
        error: null,
        onFilter
      }
    });
    expect(screen.getByText("Nothing unread.")).toBeDefined();
    fireEvent.click(screen.getByRole("radio", { name: "Problems" }));
    expect(onFilter).toHaveBeenCalledWith("problems");
  });

  it.each(["skipped", "blocked"] as const)(
    "opens the agent's editor with its check for a %s record, which has no chat",
    async (status) => {
      const { c } = renderPage({
        inbox: {
          filter: "all",
          scope: "all",
          canNarrow: false,
          onScope: vi.fn(),
          runs: [{ ...finished, status, problem: true, unread: false }],
          error: null,
          onFilter: vi.fn()
        }
      });
      fireEvent.click(screen.getByRole("button", { name: /^Open Morning overview/ }));
      expect(c.onOpenInboxRun).not.toHaveBeenCalled();
      expect(await screen.findByLabelText("Instructions")).toBeDefined();
      await waitFor(() => expect(c.onCheck).toHaveBeenCalled());
    }
  );

  it("shows the runtime's sentence for a missed slot in the row", () => {
    renderPage({
      inbox: {
        filter: "all",
        scope: "all",
        canNarrow: false,
        onScope: vi.fn(),
        runs: [
          {
            ...finished,
            status: "skipped",
            reasonText: "Missed: The model lan cannot be reached.",
            problem: true
          },
          { ...finished, sessionId: "r2", status: "skipped", reasonText: "Skipped: not running." }
        ],
        error: null,
        onFilter: vi.fn()
      }
    });
    expect(screen.getByText(/Missed: The model lan cannot be reached\./)).toBeDefined();
    expect(screen.getByText(/Skipped: not running\./)).toBeDefined();
  });

  it("shows a result's failure under that row, not under the waiting cards", async () => {
    renderPage({
      onOpenInboxRun: vi.fn().mockResolvedValue("The chat could not be opened."),
      inbox: {
        filter: "all",
        scope: "all",
        canNarrow: false,
        onScope: vi.fn(),
        runs: [finished, { ...finished, sessionId: "r2", title: "Other" }],
        error: null,
        onFilter: vi.fn()
      }
    });
    fireEvent.click(screen.getByRole("button", { name: /^Open Other/ }));
    const message = await screen.findByText("The chat could not be opened.");
    expect(message.closest("li")?.textContent).toContain("Other");
    expect(screen.getAllByText("The chat could not be opened.")).toHaveLength(1);
  });

  it("puts the empty state first and hides the empty inbox while there are no agents", () => {
    renderPage({ listing: { projectId: "p1", agents: [] } });
    expect(screen.getByText("No automations yet")).toBeDefined();
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
  });
});

describe("pause", () => {
  it("pauses one agent from its row and shows the paused pill", () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByRole("switch", { name: "Morning overview active" }));
    expect(c.onSetPaused).toHaveBeenCalledWith(morning, true);
  });

  it("shows an active agent's switch on and a paused one's off", () => {
    renderPage({
      listing: {
        projectId: "p1",
        agents: [morning, { ...morning, name: "evening", title: "Evening digest", paused: true }]
      }
    });
    expect(
      screen.getByRole("switch", { name: "Morning overview active" }).getAttribute("aria-checked")
    ).toBe("true");
    expect(
      screen.getByRole("switch", { name: "Evening digest active" }).getAttribute("aria-checked")
    ).toBe("false");
  });

  it("shows the runtime's status of a row, without a next run while paused", () => {
    const paused = { ...morning, paused: true, status: "paused" as const, statusLabel: "Paused" };
    renderPage({ listing: { projectId: "p1", agents: [paused] } });
    expect(screen.getByText("Paused")).toBeDefined();
    expect(screen.queryByText(/^Next: /)).toBeNull();
  });

  it("pauses all from the header and resumes from the banner", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Pause all automations" }));
    expect(c.onSetAllPaused).toHaveBeenCalledWith(true);
  });

  it("shows the global banner with Resume while paused", () => {
    const { c } = renderPage({ status: { ...EMPTY_AGENTS_STATUS, paused: true } });
    expect(screen.queryByRole("button", { name: "Pause all automations" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(c.onSetAllPaused).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Resume all automations" }));
    expect(c.onSetAllPaused).toHaveBeenCalledTimes(2);
  });
});

describe("labels", () => {
  it("uses the tool label on a waiting card", () => {
    renderPage({
      status: {
        ...EMPTY_AGENTS_STATUS,
        waiting: [
          {
            sessionId: "w1",
            agent: "morning",
            title: "Morning overview",
            projectId: "p1",
            toolName: "mcp__notion__create_page",
            toolLabel: "Create a Notion page"
          }
        ]
      }
    });
    expect(screen.getByText(/wants to use Create a Notion page/)).toBeDefined();
  });

  it("shows a grant's label with the raw rule as caption", async () => {
    renderPage({
      editor: { ...commands().editor, describeGrants: describing(() => "List Linear issues") }
    });
    fireEvent.click(screen.getByText("Morning overview"));
    expect(await screen.findByText("List Linear issues")).toBeDefined();
    expect(screen.getByText("mcp__linear__list_issues")).toBeDefined();
  });
});

describe("describe field and chips pre-fill the editor", () => {
  it("passes the text as instructions and the chip as a first trigger", async () => {
    renderPage({ listing: { projectId: "p1", agents: [] } });
    fireEvent.change(screen.getByRole("textbox", { name: "Describe the automation" }), {
      target: { value: "Check my inbox" }
    });
    fireEvent.click(screen.getByRole("radio", { name: "Every day at 8:00" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe(
      "Check my inbox"
    );
    expect(await screen.findByText(/^Every day at /)).toBeDefined();
  });

  it("opens the trigger sheet on a folder chip", () => {
    renderPage({ listing: { projectId: "p1", agents: [] } });
    fireEvent.click(screen.getByRole("radio", { name: "New file in folder" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("dialog", { name: /^When should .* run\?$/ })).toBeDefined();
    expect(screen.getByRole("textbox", { name: "Folder" })).toBeDefined();
  });
});

describe("agent editor", () => {
  it("takes the runtime's handle for the title and saves the definition as a new agent", async () => {
    const { c } = renderPage({ listing: { projectId: "p1", agents: [] } });
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Morning overview" } });
    await waitFor(() =>
      expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("morning-overview")
    );
    expect(c.editor.suggestName).toHaveBeenCalledWith("Morning overview", undefined, undefined);
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Do it" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      handle: "morning-overview",
      title: "Morning overview",
      prompt: "Do it",
      scope: "project"
    });
    // A new agent is created: a file that already holds the name is refused, not overwritten.
    expect(vi.mocked(c.onSave).mock.calls[0]?.[2]).toMatchObject({ create: true });
  });

  it("keeps the handle it has when the runtime cannot suggest one, and lets one be typed", async () => {
    const { c } = renderPage({ listing: { projectId: "p1", agents: [] } });
    vi.mocked(c.editor.suggestName).mockResolvedValue(null);
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekly" } });
    await waitFor(() => expect(c.editor.suggestName).toHaveBeenCalled());
    expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("");
    fireEvent.change(screen.getByLabelText("Handle"), { target: { value: "weekly" } });
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Do it" } });
    await clickSave();
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({ handle: "weekly" });
  });

  it("stops following the title once the handle was typed by hand", async () => {
    const { c } = renderPage({ listing: { projectId: "p1", agents: [] } });
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Handle"), { target: { value: "mine" } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Something else" } });
    await new Promise((resolve) => setTimeout(resolve, 600));
    // Only the typed handle is checked; no suggestion for the title is asked.
    expect(vi.mocked(c.editor.suggestName).mock.calls.map((call) => call[1])).toEqual(["mine"]);
    expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("mine");
  });

  it("blocks saving a handle the runtime refuses and shows its reason", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Handle"), { target: { value: "Morning" } });
    expect(await screen.findByText("That handle exists already.")).toBeDefined();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Handle"), { target: { value: "-x" } });
    expect(await screen.findByText("Letters and digits only.")).toBeDefined();
  });

  it("names what is missing beside Save and a click takes you to that field", async () => {
    renderPage({ listing: { projectId: "p1", agents: [] } });
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    // The reason stands once, beside Save; the run buttons wait for the same thing.
    expect(screen.getAllByRole("button", { name: "Add a title" })).toHaveLength(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Add a title" })[0]!);
    expect(document.activeElement).toBe(screen.getByLabelText("Title"));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekly" } });
    fireEvent.click((await screen.findAllByRole("button", { name: "Add instructions" }))[0]!);
    expect(document.activeElement).toBe(screen.getByLabelText("Instructions"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Do it" } });
    expect(
      screen.queryByRole("button", { name: /^(Add a title|Add instructions|Fix the handle)$/ })
    ).toBeNull();
    fireEvent.change(screen.getByLabelText("Handle"), { target: { value: "-x" } });
    fireEvent.click((await screen.findAllByRole("button", { name: "Fix the handle" }))[0]!);
    expect(document.activeElement).toBe(screen.getByLabelText("Handle"));
  });

  it("shows Unsaved changes while the draft differs from what was saved", () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Changed" } });
    expect(screen.getByText("Unsaved changes")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Instructions"), {
      target: { value: morning.prompt }
    });
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });

  it("saves the three-way notify choice", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Notify me about runs" }));
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: "Only when there is something new" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({ notifyMode: "when_result" });
  });

  it("lists the latest and earlier runs of a saved agent and opens one", async () => {
    const earlier = {
      ...finished,
      sessionId: "r0",
      unread: false,
      startedAt: Date.now() - 86_400_000
    };
    const { c } = renderPage({
      loadRuns: vi.fn().mockResolvedValue({ ok: true, value: [finished, earlier] })
    });
    fireEvent.click(screen.getByText("Morning overview"));
    const panel = await screen.findByRole("region", { name: "Runs" });
    await within(panel).findByText("Latest run");
    expect(within(panel).getByText("Earlier runs")).toBeDefined();
    fireEvent.click(within(panel).getAllByRole("button")[1] as HTMLElement);
    await waitFor(() => expect(c.onOpenInboxRun).toHaveBeenCalledWith(earlier));
  });

  it("pauses the agent from the editor", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("switch", { name: "Active" }));
    await waitFor(() => expect(c.onSetPaused).toHaveBeenCalledWith(morning, true));
  });

  it("edits an existing agent: handle fixed, grants listed and removable, test run", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    expect((screen.getByLabelText("Handle") as HTMLInputElement).disabled).toBe(true);
    expect(await screen.findByText("mcp__linear__list_issues")).toBeDefined();
    // Nothing unsaved: the test run starts the saved agent as it is.
    fireEvent.click(screen.getByRole("button", { name: "Start test run" }));
    await waitFor(() => expect(c.onRunSaved).toHaveBeenCalledWith(morning, true));
    expect(c.onTestRun).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove permission mcp__linear__list_issues" })
    );
    // The removed rule stays on screen, struck through with Undo, until the agent is saved.
    const undo = await screen.findByRole("button", {
      name: "Undo removal of mcp__linear__list_issues"
    });
    expect(screen.getByText(/1 removed/)).toBeDefined();
    fireEvent.click(undo);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Undo removal of/ })).toBeNull()
    );
    expect(screen.getByText("mcp__linear__list_issues")).toBeDefined();
  });

  it("shows the single-slot note and the waits-its-turn hint when the runtime says so", async () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    expect(await screen.findByText(/Local model with one slot/)).toBeDefined();
    expect(screen.getByText(/Unattended runs wait their turn on this server/)).toBeDefined();
  });

  it("shows only what the runtime asks for: the hint without the note", async () => {
    renderPage({
      servingFor: vi
        .fn()
        .mockResolvedValue({ locality: "remote", slots: null, warn: false, gated: true })
    });
    fireEvent.click(screen.getByText("Morning overview"));
    expect(await screen.findByText(/Unattended runs wait their turn/)).toBeDefined();
    expect(screen.queryByText(/Local model with one slot/)).toBeNull();
  });

  it("stays quiet when the runtime has no verdict to show", async () => {
    renderPage({
      servingFor: vi
        .fn()
        .mockResolvedValue({ locality: "local", slots: 4, warn: false, gated: false })
    });
    fireEvent.click(screen.getByText("Morning overview"));
    await waitFor(() => expect(screen.getByLabelText("Instructions")).toBeDefined());
    await Promise.resolve();
    expect(screen.queryByText(/Local model with one slot/)).toBeNull();
  });

  it("picks the thinking level next to the model and saves it", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(await screen.findByRole("button", { name: "Model and thinking" }));
    fireEvent.click(await screen.findByRole("radio", { name: "High" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({ thinking: "high" });
  });

  it("makes an imported agent read-only until Copy to Mokun", () => {
    const imported: AgentView = {
      ...morning,
      name: "claude-one",
      source: "claude",
      readOnly: true
    };
    renderPage({ listing: { projectId: "p1", agents: [imported] } });
    fireEvent.click(screen.getByText("Morning overview"));
    expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy to Mokun" }));
    expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(
      false
    );
  });

  it("confirms before deleting", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const alert = screen.getByRole("alertdialog");
    expect(c.onDelete).not.toHaveBeenCalled();
    fireEvent.click(within(alert).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(c.onDelete).toHaveBeenCalledWith(morning));
  });

  it("lists the triggers as rows and words the sleep note only while a schedule exists", () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    const when = screen.getByRole("region", { name: "When it runs" });
    expect(within(when).getByText("In a chat")).toBeDefined();
    expect(within(when).getByText("Weekdays at 8:00 AM")).toBeDefined();
    expect(within(when).getByRole("button", { name: "Edit" })).toBeDefined();
    expect(within(when).getByText(/A missed run is made up afterwards only while/)).toBeDefined();
    fireEvent.click(within(when).getByRole("button", { name: "Remove trigger" }));
    expect(within(when).queryByText("Weekdays at 8:00 AM")).toBeNull();
    expect(within(when).queryByText(/A missed run is made up afterwards only while/)).toBeNull();
  });
});

describe("trigger sheet", () => {
  function openSheet() {
    const view = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Add trigger…" }));
    return view;
  }

  it("offers pull requests in the Code tab only, with several occasions at once", async () => {
    openSheet();
    expect(screen.queryByRole("radio", { name: /^Pull request/ })).toBeNull();
    cleanup();
    const { c } = renderPage({ codeInFront: true });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Add trigger…" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Pull request/ }));
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    fireEvent.click(within(sheet).getByRole("switch", { name: "A check fails" }));
    fireEvent.click(within(sheet).getByText("Only mine"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Add trigger" }));
    await clickSave();
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0].triggers).toContainEqual({
      kind: "pull_request",
      on: ["opened", "check_failed"],
      mine: true
    });
  });

  it("cannot add a pull request trigger that waits for nothing", () => {
    renderPage({ codeInFront: true });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Add trigger…" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Pull request/ }));
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    fireEvent.click(within(sheet).getByRole("switch", { name: "A pull request is opened" }));
    const add = within(sheet).getByRole("button", { name: "Add trigger" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
  });

  it("heads the details with the kind's own section and subtitle, no Trigger eyebrow", () => {
    openSheet();
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    expect(within(sheet).getByRole("heading", { name: "Schedule" })).toBeDefined();
    expect(within(sheet).getByText("Runs on its own at the times you set.")).toBeDefined();
    expect(within(sheet).queryByText("Trigger")).toBeNull();
    fireEvent.click(within(sheet).getByRole("radio", { name: /New file in a folder/ }));
    expect(within(sheet).getByText("Runs when a new file lands in the folder.")).toBeDefined();
    // Every tile keeps its fixed subtitle, selected or not.
    expect(within(sheet).getByText("When a file arrives")).toBeDefined();
    expect(within(sheet).getByText("At set times")).toBeDefined();
  });

  it("builds a weekly schedule and adds it to the agent", async () => {
    openSheet();
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    fireEvent.click(within(sheet).getByRole("radio", { name: "Weekly" }));
    // Monday is pre-picked; with no day left the sheet is incomplete.
    fireEvent.click(within(sheet).getByRole("button", { name: "Mon" }));
    expect(within(sheet).getByText("Fill in the missing details.")).toBeDefined();
    expect(
      (within(sheet).getByRole("button", { name: "Add trigger" }) as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.click(within(sheet).getByRole("button", { name: "Fri" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Add trigger" }));
    expect(screen.queryByRole("dialog", { name: /^When should .* run\?$/ })).toBeNull();
    expect(await screen.findByText(/Friday at /)).toBeDefined();
  });

  it("takes the folder from the native picker", async () => {
    const { onPickFolder } = openSheet();
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    fireEvent.click(within(sheet).getByRole("radio", { name: /New file in a folder/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Choose…" }));
    await waitFor(() => expect(onPickFolder).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        (within(sheet).getByRole("textbox", { name: "Folder" }) as HTMLInputElement).value
      ).toBe("/home/me/Inbox")
    );
    fireEvent.change(within(sheet).getByLabelText("File names (optional)"), {
      target: { value: "*.pdf" }
    });
    expect(await within(sheet).findByText("New *.pdf files in /home/me/Inbox")).toBeDefined();
    fireEvent.click(within(sheet).getByRole("button", { name: "Add trigger" }));
    expect(await screen.findByText("New *.pdf files in /home/me/Inbox")).toBeDefined();
  });
});

describe("templates", () => {
  it("lists the runtime's templates with category chips and filters by one", () => {
    renderPage();
    const section = screen.getByRole("region", { name: "Start from a template" });
    expect(within(section).getByText("Invoice sorter")).toBeDefined();
    expect(within(section).getByText("Morning briefing")).toBeDefined();
    fireEvent.click(within(section).getByRole("button", { name: "Documents" }));
    expect(within(section).getByText("Invoice sorter")).toBeDefined();
    expect(within(section).queryByText("Morning briefing")).toBeNull();
    fireEvent.click(within(section).getByRole("button", { name: "All" }));
    expect(within(section).getByText("Morning briefing")).toBeDefined();
  });

  it("opens the editor pre-filled and on the folder the template still needs", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Use template Invoice sorter" }));
    expect(((await screen.findByLabelText("Instructions")) as HTMLTextAreaElement).value).toBe(
      "Sort each new invoice by sender."
    );
    expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("invoice-sorter");
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    expect((within(sheet).getByRole("textbox", { name: "Folder" }) as HTMLInputElement).value).toBe(
      "~/Downloads"
    );
  });

  it("asks for the folder first and writes it into the trigger path and the grant", async () => {
    const watcher = { ...invoices, grants: ["Read(~/Downloads/**)"], grantFolder: "~/Downloads" };
    const { c, onPickFolder } = renderPage({
      templates: { list: [watcher], connectors: new Map() }
    });
    fireEvent.click(screen.getByRole("button", { name: "Use template Invoice sorter" }));
    await waitFor(() => expect(onPickFolder).toHaveBeenCalledTimes(1));
    const sheet = await screen.findByRole("dialog", { name: /^When should .* run\?$/ });
    expect((within(sheet).getByRole("textbox", { name: "Folder" }) as HTMLInputElement).value).toBe(
      "/home/me/Inbox"
    );
    await clickSave();
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(JSON.stringify(vi.mocked(c.onSave).mock.calls[0]?.[0])).toContain(
      "Read(/home/me/Inbox/**)"
    );
  });

  it("saves the template's tools, notify mode and chat settings", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Use template Morning briefing" }));
    // `morning` is already an agent: the runtime offers the free one.
    await waitFor(() =>
      expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("morning-2")
    );
    await clickSave();
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      handle: "morning-2",
      tools: ["Read", "Write"],
      notifyMode: "when_result",
      session: "new"
    });
  });

  it("offers Connect for a connector the template works with", () => {
    const { c } = renderPage();
    const section = screen.getByRole("region", { name: "Start from a template" });
    expect(within(section).getByText("Needs Todoist")).toBeDefined();
    fireEvent.click(within(section).getByRole("button", { name: "Connect" }));
    expect(c.onOpenConnectors).toHaveBeenCalled();
  });

  it("says nothing about a connector that is already connected", () => {
    renderPage({
      templates: {
        list: [briefing],
        connectors: new Map([["todoist", { title: "Todoist", connected: true }]])
      }
    });
    expect(screen.queryByText("Needs Todoist")).toBeNull();
  });

  it("shows none while the catalog is empty", () => {
    renderPage({ templates: { list: [], connectors: new Map() } });
    expect(screen.queryByRole("region", { name: "Start from a template" })).toBeNull();
  });
});

describe("opening straight into an editor", () => {
  it("opens a new agent filled from a chat", async () => {
    renderPage(
      {},
      {
        key: 1,
        kind: "new",
        prefill: { prompt: "File my receipts.", title: "Receipts", grants: ["mail_search"] }
      }
    );
    await waitFor(() =>
      expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe(
        "File my receipts."
      )
    );
    expect(await screen.findByText("mail_search")).toBeDefined();
    expect(screen.getByDisplayValue("Receipts")).toBeDefined();
  });

  it("opens an existing agent by handle, waiting for the catalog", async () => {
    const request: AgentsRequest = { key: 1, kind: "edit", name: "morning" };
    const first = commands({ listing: null });
    const { rerender } = render(
      <AgentsPage
        mode="light"
        commands={first}
        modelOptions={[]}
        appDefaultModel={null}
        onPickFolder={vi.fn()}
        request={request}
      />
    );
    expect(screen.queryByLabelText("Instructions")).toBeNull();
    rerender(
      <AgentsPage
        mode="light"
        commands={commands()}
        modelOptions={[]}
        appDefaultModel={null}
        onPickFolder={vi.fn()}
        request={request}
      />
    );
    await waitFor(() =>
      expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe(
        "Summarize my tickets by priority."
      )
    );
  });

  it("stays on the overview when the requested agent no longer exists", async () => {
    renderPage({}, { key: 1, kind: "edit", name: "deleted" });
    await waitFor(() => expect(screen.getByText("Morning overview")).toBeDefined());
    expect(screen.queryByLabelText("Instructions")).toBeNull();
  });
});

describe("script runs", () => {
  it("switches to a command, hides the model and allows exactly that command", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("radio", { name: "Script (no AI)" }));
    expect(screen.queryByLabelText("Instructions")).toBeNull();
    expect(document.getElementById("agent-model")).toBeNull();
    fireEvent.change(screen.getByLabelText("Command"), { target: { value: "df -h" } });
    // Whether the script is covered is the runtime's verdict about the saved agent: not before saving.
    expect(screen.getByText("Checked when saved.")).toBeDefined();
    expect(screen.queryByText(/Not allowed yet/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Allow this command when unattended" }));
    expect(await screen.findByText("df -h")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      mode: "script",
      script: "df -h",
      grants: ["mcp__linear__list_issues", "Bash(df -h)"]
    });
  });

  it("shows the runtime's reason when the command cannot be allowed, until it is edited", async () => {
    const { c } = renderPage();
    vi.mocked(c.editor.editGrants).mockResolvedValueOnce({ error: "Not one plain command." });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("radio", { name: "Script (no AI)" }));
    fireEvent.change(screen.getByLabelText("Command"), { target: { value: "ls && df" } });
    fireEvent.click(screen.getByRole("button", { name: "Allow this command when unattended" }));
    expect(await screen.findByText("Not one plain command.")).toBeDefined();
    expect(c.editor.editGrants).toHaveBeenCalledWith(morning.grants, {
      kind: "command",
      text: "ls && df",
      add: true
    });
    fireEvent.change(screen.getByLabelText("Command"), { target: { value: "ls" } });
    expect(screen.queryByText("Not one plain command.")).toBeNull();
  });

  it("cannot save a script agent without a command", () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("radio", { name: "Script (no AI)" }));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  const savedScript = (scriptGranted: boolean): AgentView => ({
    ...morning,
    mode: "script",
    script: "ls",
    grants: ["Bash(ls:*)"],
    scriptGranted
  });

  it("opens a saved script agent in script mode with the runtime's verdict on its grant", () => {
    renderPage({ listing: { projectId: "p1", agents: [savedScript(true)] } });
    fireEvent.click(screen.getByText("Morning overview"));
    expect((screen.getByLabelText("Command") as HTMLInputElement).value).toBe("ls");
    expect(screen.getByRole("status", { name: "Allowed when unattended." })).toBeDefined();
  });

  it("says a saved script is not allowed when the runtime says so, and checks again after an edit", () => {
    renderPage({ listing: { projectId: "p1", agents: [savedScript(false)] } });
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getByText(/Not allowed yet/)).toBeDefined();
    fireEvent.change(screen.getByLabelText("Command"), { target: { value: "ls -l" } });
    expect(screen.queryByText(/Not allowed yet/)).toBeNull();
    expect(screen.getByText("Checked when saved.")).toBeDefined();
  });
});

describe("afterwards", () => {
  it("saves one-chat and file delivery and links the last file", async () => {
    const delivered = { ...finished, deliveredFile: "library/agent-runs/morning/2026-11-06.md" };
    const { c } = renderPage({
      loadRuns: vi.fn().mockResolvedValue({ ok: true, value: [delivered] })
    });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("switch", { name: "Continue in one chat" }));
    fireEvent.click(screen.getByRole("switch", { name: "Also save as file in the library" }));
    expect(await screen.findByText("Latest file: 2026-11-06.md")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Open library" }));
    expect(c.onOpenLibrary).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      session: "same",
      deliverFile: true
    });
  });
});

describe("check now", () => {
  it("shows what the last preflight found and what a fresh check says", async () => {
    const blocked: AgentView = {
      ...morning,
      diagnostics: [
        { code: "mcp_not_connected", subject: "linear", text: "linear is not connected." }
      ]
    };
    const onCheck = vi.fn().mockResolvedValue({ ok: true, value: { ok: true, problems: [] } });
    renderPage({ listing: { projectId: "p1", agents: [blocked] }, onCheck });
    // The row carries the problem as a pill.
    expect(screen.getByText("linear is not connected.")).toBeDefined();
    fireEvent.click(screen.getByText("Morning overview"));
    const card = screen.getByRole("region", { name: "Ready to run on its own?" });
    expect(within(card).getByText("linear is not connected.")).toBeDefined();
    fireEvent.click(within(card).getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(onCheck).toHaveBeenCalledWith(blocked));
    expect(await within(card).findByText("Everything is ready.")).toBeDefined();
    expect(within(card).queryByText("linear is not connected.")).toBeNull();
  });

  it("shows why a check failed to run", async () => {
    renderPage({ onCheck: vi.fn().mockResolvedValue({ ok: false, error: "offline" }) });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect((await screen.findByRole("alert")).textContent).toContain("offline");
  });

  it("is not offered for a new agent", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    expect(screen.queryByRole("region", { name: "Ready to run on its own?" })).toBeNull();
  });
});

describe("once and cron triggers", () => {
  function openSheet() {
    const view = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Add trigger…" }));
    return view;
  }

  it("builds a one-time trigger from a date and a time", async () => {
    openSheet();
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Once/ }));
    fireEvent.change(within(sheet).getByLabelText("Date"), { target: { value: "2099-03-04" } });
    fireEvent.change(within(sheet).getByLabelText("Time", { selector: "input" }), {
      target: { value: "09:30" }
    });
    const add = within(sheet).getByRole("button", { name: "Add trigger" }) as HTMLButtonElement;
    await waitFor(() => expect(add.disabled).toBe(false));
    fireEvent.click(add);
    expect(screen.queryByRole("dialog", { name: /^When should .* run\?$/ })).toBeNull();
    expect(await screen.findByText(/Once on 2099-03-04T09:30/)).toBeDefined();
  });

  it("refuses a one-time trigger the runtime has no run left for", async () => {
    const previewTrigger = vi.fn().mockResolvedValue({ valid: true, summary: "Once", next: [] });
    renderPage({ editor: { ...commands().editor, previewTrigger } });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Add trigger…" }));
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Once/ }));
    fireEvent.change(within(sheet).getByLabelText("Date"), { target: { value: "2001-01-01" } });
    expect(await within(sheet).findByText(/no run is left ahead/)).toBeDefined();
    expect(
      (within(sheet).getByRole("button", { name: "Add trigger" }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it("lets the runtime validate a cron expression and show the next runs", async () => {
    openSheet();
    const sheet = screen.getByRole("dialog", { name: /^When should .* run\?$/ });
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Custom \(cron\)/ }));
    const add = within(sheet).getByRole("button", { name: "Add trigger" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(within(sheet).getByLabelText("Cron expression"), {
      target: { value: "61 9 * * *" }
    });
    expect(await within(sheet).findByText("Minute 61 is out of range.")).toBeDefined();
    expect(add.disabled).toBe(true);
    fireEvent.change(within(sheet).getByLabelText("Cron expression"), {
      target: { value: "0 9 * * 1-5" }
    });
    expect(await within(sheet).findByText("Next runs")).toBeDefined();
    await waitFor(() => expect(add.disabled).toBe(false));
    fireEvent.click(add);
    expect(await screen.findByText("0 9 * * 1-5")).toBeDefined();
  });

  it("shows a spent one-time trigger as done, uneditable, and keeps it on save", async () => {
    const spent = { kind: "schedule", every: "once", at: "2026-01-02T08:00" } as const;
    const withOnce: AgentView = {
      ...morning,
      triggers: [morning.triggers[0]!, spent],
      doneTriggers: [1]
    };
    const { c } = renderPage({ listing: { projectId: "p1", agents: [withOnce] } });
    fireEvent.click(screen.getByText("Morning overview"));
    const done = screen.getByRole("button", { name: /· done$/ }) as HTMLButtonElement;
    expect(done.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      triggers: [morning.triggers[0], spent]
    });
  });
});

describe("results with problems", () => {
  it("shows a blocked run's sentence", () => {
    const blocked: AgentRunView = {
      ...finished,
      sessionId: "b1",
      status: "blocked",
      unread: false,
      problem: true,
      reasonText: "The model qwen cannot be reached."
    };
    renderPage({
      inbox: {
        filter: "problems",
        scope: "all",
        canNarrow: false,
        onScope: vi.fn(),
        runs: [blocked],
        error: null,
        onFilter: vi.fn()
      }
    });
    const row = screen.getByRole("button", { name: /Open/ });
    expect(row.textContent).toContain("The model qwen cannot be reached.");
  });
});

describe("dry run", () => {
  const dryRun: AgentRunView = {
    ...finished,
    sessionId: "dry-1",
    trigger: "test",
    dryRun: true,
    wouldDo: [
      {
        tool: "mcp_linear_create_issue",
        label: "Create a Linear issue",
        access: "write",
        rule: "mcp__linear__create_issue",
        argsSummary: "Title: Weekly summary"
      }
    ],
    neededGrants: ["mcp__linear__create_issue"]
  };

  it("runs the form without saving it and lists what it would have done", async () => {
    const loadRuns = vi.fn().mockResolvedValue({ ok: true, value: [dryRun] });
    const { c } = renderPage({ loadRuns });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: /^Dry run/ }));
    await waitFor(() => expect(c.onDryRun).toHaveBeenCalled());
    expect(vi.mocked(c.onDryRun).mock.calls[0]?.[0]).toMatchObject({ handle: "morning" });
    // Nothing is written and no trust review is triggered by a look.
    expect(c.onSave).not.toHaveBeenCalled();
    expect(c.clearTrustReview).not.toHaveBeenCalled();
    expect(await screen.findByText("Create a Linear issue")).toBeDefined();
    expect(screen.getByText("Title: Weekly summary")).toBeDefined();
    expect(screen.getByRole("img", { name: "Changes things" })).toBeDefined();
  });

  it("merges the needed rules as unsaved changes with Allow all", async () => {
    const loadRuns = vi.fn().mockResolvedValue({ ok: true, value: [dryRun] });
    const { c } = renderPage({ loadRuns });
    fireEvent.click(screen.getByText("Morning overview"));
    expect(
      await screen.findByText(/This automation needs: mcp__linear__create_issue/)
    ).toBeDefined();
    expect(c.onSave).not.toHaveBeenCalled();
    // The card says before the click that this edits the form, not the saved agent.
    expect(
      screen.getByText("This only adds the rules to the form. Save to apply them.")
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Allow all" }));
    // The rule grammar is the runtime's: the rules go through its grant edit.
    await waitFor(() => expect(screen.queryByText(/This agent needs/)).toBeNull());
    expect(c.editor.editGrants).toHaveBeenCalledWith(["mcp__linear__list_issues"], {
      kind: "addRules",
      rules: ["mcp__linear__create_issue"]
    });
    expect(screen.getByText("Added to the form. Save to apply.")).toBeDefined();
    expect(await screen.findByText("New")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      grants: ["mcp__linear__list_issues", "mcp__linear__create_issue"]
    });
  });

  it("Review adds the rules and highlights them in the editor", async () => {
    const loadRuns = vi.fn().mockResolvedValue({ ok: true, value: [dryRun] });
    renderPage({ loadRuns });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    await waitFor(() =>
      expect(document.querySelectorAll('[data-grant-tag="new"]').length).toBeGreaterThan(0)
    );
  });

  it("dry-runs an agent that was never saved", async () => {
    const { c } = renderPage({ listing: { projectId: "p1", agents: [] } });
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Fresh" } });
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Do it" } });
    await waitFor(() =>
      expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("fresh")
    );
    fireEvent.click(screen.getByRole("button", { name: /^Dry run/ }));
    await waitFor(() => expect(c.onDryRun).toHaveBeenCalled());
    expect(vi.mocked(c.onDryRun).mock.calls[0]?.[0]).toMatchObject({
      handle: "fresh",
      isNew: true
    });
    expect(c.onSave).not.toHaveBeenCalled();
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("shows a failed start in the editor", async () => {
    const onDryRun = vi.fn().mockResolvedValue({ ok: false, error: "No model is reachable." });
    renderPage({ onDryRun });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: /^Dry run/ }));
    expect(await screen.findByText("No model is reachable.")).toBeDefined();
  });
});

describe("editor kept while another page shows", () => {
  const dryRun: AgentRunView = {
    ...finished,
    sessionId: "dry-1",
    trigger: "test",
    dryRun: true,
    wouldDo: [
      {
        tool: "mcp_linear_create_issue",
        label: "Create a Linear issue",
        access: "write",
        rule: "mcp__linear__create_issue",
        argsSummary: ""
      }
    ],
    neededGrants: ["mcp__linear__create_issue"]
  };

  function Host({ c, shown }: { c: AgentsCommands; shown: boolean }) {
    const workspace = useAgentsWorkspace();
    return shown ? (
      <AgentsPage
        mode="light"
        commands={c}
        modelOptions={[]}
        appDefaultModel={null}
        onPickFolder={vi.fn()}
        workspace={workspace}
      />
    ) : (
      <span>chat</span>
    );
  }

  it("brings back the same editor with its dry run and unsaved edits", async () => {
    const loadRuns = vi.fn().mockResolvedValue({ ok: true, value: [dryRun] });
    const c = commands({ loadRuns });
    const view = render(<Host c={c} shown />);
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: /^Dry run/ }));
    await waitFor(() => expect(c.onDryRun).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: "Allow all" }));
    expect(await screen.findByText("Create a Linear issue")).toBeDefined();

    view.rerender(<Host c={c} shown={false} />);
    expect(screen.queryByText("Create a Linear issue")).toBeNull();
    view.rerender(<Host c={c} shown />);

    expect(await screen.findByText("Create a Linear issue")).toBeDefined();
    expect(screen.getByRole("region", { name: "Dry run" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Show full run" })).toBeDefined();
    expect(screen.queryByText(/This agent needs/)).toBeNull();
    expect(c.onDryRun).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      grants: ["mcp__linear__list_issues", "mcp__linear__create_issue"]
    });
  });

  it("drops the editor once the user leaves it with Back", async () => {
    const c = commands();
    const view = render(<Host c={c} shown />);
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    view.rerender(<Host c={c} shown={false} />);
    view.rerender(<Host c={c} shown />);
    expect(screen.getByRole("heading", { name: "Automations", level: 1 })).toBeDefined();
  });
});

describe("describe, draft, confirm", () => {
  const receipt = {
    title: "Receipt filer",
    name: "receipt-filer",
    description: "Files receipts.",
    prompt: "Move every new receipt into the year folder.",
    triggers: [{ kind: "folder" as const, path: "/home/me/Inbox", pattern: "*.pdf" }],
    tools: [],
    grants: ["WebSearch"],
    notifyMode: "when_result" as const,
    warnings: [{ code: "grant_dropped", subject: "Bash" }]
  };

  function describeIt(text: string): void {
    fireEvent.change(screen.getByLabelText("Describe the automation"), {
      target: { value: text }
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  }

  it("shows the model's draft on a confirm card and creates it as shown", async () => {
    const draftFromText = vi.fn().mockResolvedValue(receipt);
    const { c } = renderPage({ editor: { ...commands().editor, draftFromText } });
    describeIt("file my receipts");
    const card = await screen.findByRole("region", { name: "Proposed automation" });
    expect(draftFromText).toHaveBeenCalledWith("file my receipts");
    expect(within(card).getByText("Receipt filer")).toBeDefined();
    expect(within(card).getByText("@receipt-filer")).toBeDefined();
    expect(within(card).getByText(/Move every new receipt/)).toBeDefined();
    expect(within(card).getByText("Can read files.")).toBeDefined();
    expect(within(card).getByText("A permission was left out: Bash")).toBeDefined();
    fireEvent.click(within(card).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({
      handle: "receipt-filer",
      title: "Receipt filer",
      grants: ["WebSearch"]
    });
  });

  it("opens the editor pre-filled with the draft on Edit", async () => {
    const draftFromText = vi.fn().mockResolvedValue(receipt);
    renderPage({ editor: { ...commands().editor, draftFromText } });
    describeIt("file my receipts");
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(((await screen.findByLabelText("Instructions")) as HTMLTextAreaElement).value).toBe(
      receipt.prompt
    );
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Receipt filer");
  });

  it("falls back to the plain pre-fill without a word when no draft can be had", async () => {
    renderPage();
    describeIt("remind me about invoices");
    expect(((await screen.findByLabelText("Instructions")) as HTMLTextAreaElement).value).toBe(
      "remind me about invoices"
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps a chip an explicit pick: no model call", async () => {
    const draftFromText = vi.fn().mockResolvedValue(receipt);
    renderPage({ editor: { ...commands().editor, draftFromText } });
    fireEvent.click(screen.getByRole("radio", { name: "Every day at 8:00" }));
    describeIt("brief me");
    await screen.findByLabelText("Instructions");
    expect(draftFromText).not.toHaveBeenCalled();
  });
});

describe("background code projects", () => {
  it("says so on the page when the shell kept only some", () => {
    renderPage({ keepAliveSkipped: 2 });
    expect(screen.getByRole("note").textContent).toContain("2 more with scheduled automations");
  });
});

describe("unsaved edits", () => {
  it("tells the shell's leave guard about unsaved edits, and only then", () => {
    const probes: Array<() => boolean> = [];
    const c = commands();
    render(
      <AgentsPage
        mode="light"
        commands={c}
        modelOptions={[]}
        appDefaultModel={null}
        onPickFolder={vi.fn()}
        leaveGuard={{
          register: (probe) => {
            probes.push(probe);
            return () => {};
          },
          changed: () => {}
        }}
      />
    );
    const dirty = () => probes[probes.length - 1]?.() ?? false;
    expect(dirty()).toBe(false);
    fireEvent.click(screen.getByText("Morning overview"));
    expect(dirty()).toBe(false);
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Something new" } });
    expect(dirty()).toBe(true);
  });

  it("stays in the editor with edits typed while the save was on its way", async () => {
    let finish: (value: null) => void = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<null>((resolve) => {
          finish = resolve;
        })
    );
    renderPage({ onSave });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "First, more" } });
    await act(async () => finish(null));
    expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe(
      "First, more"
    );
  });

  it("stays in the editor after a save and says Saved until the next edit", async () => {
    const onSave = vi.fn(async (_draft: unknown, onSaved?: () => void) => {
      onSaved?.();
      return null;
    });
    renderPage({ onSave });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved")).toBeDefined();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe("First");
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Second" } });
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.getByText("Unsaved changes")).toBeDefined();
  });

  it("starts a run of the version on screen: Save and run / Save and test while unsaved", async () => {
    const { c } = renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getByRole("button", { name: "Start test run" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    await waitFor(() => expect(c.onRunSaved).toHaveBeenCalledWith(morning, false));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Changed" } });
    expect(screen.queryByRole("button", { name: "Start test run" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save and test" }));
    await waitFor(() => expect(c.onTestRun).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Save and run" }));
    await waitFor(() =>
      expect(c.onSaveAndRun).toHaveBeenCalledWith(
        expect.objectContaining({ prompt: "Changed" }),
        false,
        expect.any(Function),
        expect.any(Object)
      )
    );
    expect(c.onRunSaved).toHaveBeenCalledTimes(1);
  });

  it("after the first save a new agent is that saved agent: Runs, Check and Delete appear", async () => {
    const fresh: AgentView = { ...morning, name: "fresh", title: "Fresh" };
    let rerenderPage: (listing: AgentsCommands["listing"]) => void = () => {};
    const onSave = vi.fn(async (_draft: unknown, onSaved?: () => void) => {
      onSaved?.();
      rerenderPage({ projectId: "p1", agents: [fresh] });
      return null;
    });
    const c = commands({ onSave, listing: { projectId: "p1", agents: [] } });
    const props = {
      mode: "light" as const,
      modelOptions: [],
      appDefaultModel: null,
      onPickFolder: vi.fn()
    };
    const { rerender } = render(<AgentsPage {...props} commands={c} />);
    rerenderPage = (listing) => rerender(<AgentsPage {...props} commands={{ ...c, listing }} />);
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Fresh" } });
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Do it" } });
    await waitFor(() =>
      expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("fresh")
    );
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved")).toBeDefined();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Check now" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Run now" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Fresh", level: 1 })).toBeDefined();
  });

  it("a new agent never runs unsaved: its first test run is Save and test", async () => {
    const { c } = renderPage({ listing: { projectId: "p1", agents: [] } });
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    expect(screen.getByRole("button", { name: "Save and test" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
    expect(c.onRunSaved).not.toHaveBeenCalled();
  });

  it("starts one run per Run now while the first is on its way", async () => {
    let finish: (value: null) => void = () => {};
    const onRunNow = vi.fn(
      () =>
        new Promise<null>((resolve) => {
          finish = resolve;
        })
    );
    renderPage({ onRunNow });
    const button = screen.getByRole("button", { name: /Run Morning overview now/ });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onRunNow).toHaveBeenCalledTimes(1);
    await act(async () => finish(null));
    fireEvent.click(button);
    expect(onRunNow).toHaveBeenCalledTimes(2);
  });

  it("goes back at once when nothing changed", () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByText("Discard unsaved changes?")).toBeNull();
    expect(screen.getByRole("button", { name: "New automation" })).toBeDefined();
  });

  it("asks before Back throws edits away, and keeps editing on request", () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Something new" } });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("Discard unsaved changes?")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe(
      "Something new"
    );
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard anyway" }));
    expect(screen.getByRole("button", { name: "New automation" })).toBeDefined();
  });

  it("holds back a request that would replace the open editor until the user agrees", async () => {
    const c = commands();
    const props = {
      mode: "light" as const,
      commands: c,
      modelOptions: [],
      appDefaultModel: null,
      onPickFolder: vi.fn()
    };
    const { rerender } = render(<AgentsPage {...props} />);
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Edited" } });
    rerender(
      <AgentsPage
        {...props}
        request={{ key: 1, kind: "new", prefill: { prompt: "From a chat" } }}
      />
    );
    await waitFor(() => expect(screen.getByText("Discard unsaved changes?")).toBeDefined());
    expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe("Edited");
    fireEvent.click(screen.getByRole("button", { name: "Discard anyway" }));
    await waitFor(() =>
      expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe(
        "From a chat"
      )
    );
  });

  it("after a test run saved a new agent whose run then failed, the editor is not blocked by its own handle", async () => {
    const fresh: AgentView = { ...morning, name: "fresh", title: "Fresh" };
    let rerenderPage: (listing: AgentsCommands["listing"]) => void = () => {};
    const onTestRun = vi.fn(async (_draft: unknown, onSaved?: () => void) => {
      onSaved?.();
      // The runtime's catalog now lists the saved agent.
      rerenderPage({ projectId: "p1", agents: [fresh] });
      return "blocked: no model";
    });
    const c = commands({ onTestRun, listing: { projectId: "p1", agents: [] } });
    const props = {
      mode: "light" as const,
      modelOptions: [],
      appDefaultModel: null,
      onPickFolder: vi.fn()
    };
    const { rerender } = render(<AgentsPage {...props} commands={c} />);
    rerenderPage = (listing) => rerender(<AgentsPage {...props} commands={{ ...c, listing }} />);
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Fresh" } });
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Do it" } });
    await waitFor(() =>
      expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("fresh")
    );
    fireEvent.click(screen.getByRole("button", { name: "Save and test" }));
    await waitFor(() => expect(screen.getByText("blocked: no model")).toBeDefined());
    expect(screen.queryByText("That handle exists already.")).toBeNull();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(
      false
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
  });
});

describe("pause switch", () => {
  it("follows the state the runtime pushes", () => {
    const base = commands();
    const { rerender } = render(
      <AgentsPage
        mode="light"
        commands={base}
        modelOptions={[]}
        appDefaultModel={null}
        onPickFolder={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getByRole("switch", { name: "Active" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    rerender(
      <AgentsPage
        mode="light"
        commands={{ ...base, listing: { projectId: "p1", agents: [{ ...morning, paused: true }] } }}
        modelOptions={[]}
        appDefaultModel={null}
        onPickFolder={vi.fn()}
      />
    );
    expect(screen.getByRole("switch", { name: "Active" }).getAttribute("aria-checked")).toBe(
      "false"
    );
  });
});

describe("triggers this version does not know", () => {
  it("shows them as unsupported, cannot edit them and writes them back on save", async () => {
    const raw = { kind: "webhook", url: "https://example.org/hook" };
    const withHook: AgentView = {
      ...morning,
      triggers: [morning.triggers[0]!, { kind: "opaque", raw }],
      triggerSummaries: ["Weekdays at 8:00 AM", "A trigger this version cannot edit"]
    };
    const { c } = renderPage({ listing: { projectId: "p1", agents: [withHook] } });
    fireEvent.click(screen.getByText("Morning overview"));
    const chip = (await screen.findByRole("button", {
      name: "A trigger this version cannot edit"
    })) as HTMLButtonElement;
    expect(chip.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    const draft = vi.mocked(c.onSave).mock.calls[0]?.[0];
    expect(draft?.triggers[1]).toEqual({ kind: "opaque", raw });
  });
});

describe("trust", () => {
  const untrusted: AgentView = {
    ...morning,
    grants: ["Bash(git status)"],
    trust: "untrusted",
    trustDigest: "d1"
  };

  it("marks an untrusted agent in the list and asks for trust in the editor, never on its own", async () => {
    const { c } = renderPage({ listing: { projectId: "p1", agents: [untrusted] } });
    expect(screen.getByText("Needs your trust")).toBeDefined();
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getAllByText("Needs your trust").length).toBeGreaterThan(1);
    expect(c.onTrust).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/Can read files\./)).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "Trust this automation" }));
    await waitFor(() => expect(c.onTrust).toHaveBeenCalledWith(untrusted));
  });

  it("shows the script and says the file changed when it did", () => {
    renderPage({
      listing: {
        projectId: "p1",
        agents: [{ ...untrusted, trust: "changed", mode: "script", script: "rm -rf build" }]
      }
    });
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getByText("rm -rf build")).toBeDefined();
    expect(screen.getByText(/changed since you trusted it/)).toBeDefined();
  });

  it("offers nothing for a trusted agent", () => {
    renderPage({ listing: { projectId: "p1", agents: [{ ...untrusted, trust: "trusted" }] } });
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.queryByRole("button", { name: "Trust this automation" })).toBeNull();
  });

  it("follows the listing: the trust card goes once the runtime reports the agent trusted", () => {
    const c = commands({ listing: { projectId: "p1", agents: [untrusted] } });
    const page = (value: AgentsCommands) => (
      <AgentsPage
        mode="light"
        commands={value}
        modelOptions={[]}
        appDefaultModel={null}
        onPickFolder={vi.fn()}
      />
    );
    const { rerender } = render(page(c));
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getByRole("button", { name: "Trust this automation" })).toBeDefined();
    rerender(
      page({ ...c, listing: { projectId: "p1", agents: [{ ...untrusted, trust: "trusted" }] } })
    );
    expect(screen.queryByRole("button", { name: "Trust this automation" })).toBeNull();
  });

  it("lets the user take back the permission links were given", () => {
    const revoke = vi.fn();
    renderPage({ linkConsent: { allowed: () => true, revoke } });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Revoke link permission" }));
    expect(revoke).toHaveBeenCalledWith(morning);
  });
});

describe("round-4 page behaviour", () => {
  it("shows a broken trigger on the agent's row", () => {
    renderPage({
      status: {
        ...EMPTY_AGENTS_STATUS,
        triggerDiagnostics: [
          {
            agent: "morning",
            title: "Morning overview",
            projectId: "p1",
            message: "Folder is gone"
          },
          { agent: "other", title: "Other", projectId: "p1", message: "Not mine" }
        ]
      }
    });
    expect(screen.getByText("Folder is gone")).toBeDefined();
    expect(screen.queryByText(/Not mine/)).toBeNull();
  });

  it("offers Results of this project only when a project is served", () => {
    const onScope = vi.fn();
    renderPage({
      inbox: {
        filter: "all",
        scope: "all",
        canNarrow: true,
        onScope,
        runs: [],
        error: null,
        onFilter: vi.fn()
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "This project" }));
    expect(onScope).toHaveBeenCalledWith("project");
  });

  it("clears the tool limit and saves it as an explicit empty list", async () => {
    const { c } = renderPage({
      listing: { projectId: "p1", agents: [{ ...morning, tools: ["Read", "Grep"] }] }
    });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.click(screen.getByRole("button", { name: "Remove tool Read" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove all" }));
    expect(screen.queryByRole("group", { name: "Tools it may use" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(vi.mocked(c.onSave).mock.calls[0]?.[0]).toMatchObject({ tools: [] });
  });

  it("puts the safe dry run first and keeps the real test run apart", () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    const buttons = screen.getAllByRole("button").map((button) => button.textContent);
    const dryRun = buttons.findIndex((text) => text?.startsWith("Dry run"));
    expect(dryRun).toBeGreaterThan(-1);
    expect(dryRun).toBeLessThan(buttons.indexOf("Start test run"));
    expect(screen.getByText("Safe")).toBeDefined();
  });

  it("explains the chosen notify mode", () => {
    renderPage();
    fireEvent.click(screen.getByText("Morning overview"));
    expect(screen.getByText(/Every finished run notifies you/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Notify me about runs" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Never" }));
    expect(screen.getByText(/Runs still appear in Results/)).toBeDefined();
  });

  it("opens the trust card when a save left powers untrusted", async () => {
    const clearTrustReview = vi.fn();
    renderPage({
      trustReview: "morning",
      clearTrustReview,
      listing: {
        projectId: "p1",
        agents: [
          { ...morning, grants: ["Bash(git status)"], trust: "untrusted", trustDigest: "d1" }
        ]
      }
    });
    expect(await screen.findByRole("button", { name: "Trust this automation" })).toBeDefined();
    expect(clearTrustReview).toHaveBeenCalled();
  });

  it("keeps the run-now tooltip and retries a failed row action", async () => {
    const onRunNow = vi
      .fn()
      .mockResolvedValueOnce("The run could not be started.")
      .mockResolvedValue(null);
    renderPage({ onRunNow });
    const button = screen.getByRole("button", { name: "Run Morning overview now" });
    expect(button.getAttribute("title")).toContain("real run");
    fireEvent.click(button);
    await screen.findByText(/could not be started/);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(onRunNow).toHaveBeenCalledTimes(2));
  });
});

describe("saving with a precondition", () => {
  const withDigest: AgentView = { ...morning, trustDigest: "digest-1" };
  type SaveCall = [unknown, ((digest?: string) => void) | undefined, Record<string, unknown>];
  const lastCall = (c: AgentsCommands, index = -1): SaveCall =>
    vi.mocked(c.onSave).mock.calls.at(index) as unknown as SaveCall;

  it("sends the digest the editor loaded, and the digest of what it wrote for the next save", async () => {
    const onSave = vi.fn(async (_draft: unknown, onSaved?: (digest?: string) => void) => {
      onSaved?.("digest-2");
      return null;
    });
    const { c } = renderPage({ onSave, listing: { projectId: "p1", agents: [withDigest] } });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "One" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalledTimes(1));
    expect(lastCall(c)[2]).toMatchObject({ expectedDigest: "digest-1" });
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Two" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalledTimes(2));
    expect(lastCall(c)[2]).toMatchObject({ expectedDigest: "digest-2" });
  });

  it("names a changed file and offers Reload and Save anyway; nothing is overwritten silently", async () => {
    const onReload = vi.fn().mockResolvedValue({
      ...withDigest,
      prompt: "Edited on disk",
      trustDigest: "digest-9"
    });
    const onSave = vi
      .fn()
      .mockImplementationOnce(
        async (
          _draft: unknown,
          _saved: unknown,
          options?: { onRefused?: (code: "agent_changed" | "agent_exists") => void }
        ) => {
          options?.onRefused?.("agent_changed");
          return "The file changed.";
        }
      )
      .mockImplementation(async (_draft: unknown, onSaved?: (digest?: string) => void) => {
        onSaved?.("digest-3");
        return null;
      });
    const { c } = renderPage({
      onSave,
      onReload,
      listing: { projectId: "p1", agents: [withDigest] }
    });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("This automation changed on disk")).toBeDefined();
    // The notice stands instead of the generic failure.
    expect(screen.queryByText("The file changed.")).toBeNull();

    // Save anyway: the same form, without the digest condition.
    fireEvent.click(screen.getByRole("button", { name: "Save anyway" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalledTimes(2));
    expect(lastCall(c)[2]).not.toHaveProperty("expectedDigest");
    await waitFor(() => expect(screen.queryByText("This automation changed on disk")).toBeNull());
  });

  it("reloads the file after asking, since the form has edits", async () => {
    const onReload = vi.fn().mockResolvedValue({
      ...withDigest,
      prompt: "Edited on disk",
      trustDigest: "digest-9"
    });
    const onSave = vi.fn(
      async (
        _draft: unknown,
        _saved: unknown,
        options?: { onRefused?: (code: "agent_changed" | "agent_exists") => void }
      ) => {
        options?.onRefused?.("agent_changed");
        return "The file changed.";
      }
    );
    const { c } = renderPage({
      onSave,
      onReload,
      listing: { projectId: "p1", agents: [withDigest] }
    });
    fireEvent.click(screen.getByText("Morning overview"));
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
    expect(screen.getByText("Reload and discard your changes?")).toBeDefined();
    expect(onReload).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reload" })
    );
    await waitFor(() =>
      expect((screen.getByLabelText("Instructions") as HTMLTextAreaElement).value).toBe(
        "Edited on disk"
      )
    );
    expect(screen.queryByText("This automation changed on disk")).toBeNull();
    // The next save is conditional on the file it just took.
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Again" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalledTimes(2));
    expect(lastCall(c)[2]).toMatchObject({ expectedDigest: "digest-9" });
  });

  it("says a refused handle is taken and asks the runtime for another", async () => {
    const onSave = vi.fn(
      async (
        _draft: unknown,
        _saved: unknown,
        options?: { onRefused?: (code: "agent_changed" | "agent_exists") => void }
      ) => {
        options?.onRefused?.("agent_exists");
        return "exists";
      }
    );
    const { c } = renderPage({ onSave, listing: { projectId: "p1", agents: [] } });
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Fresh" } });
    fireEvent.change(screen.getByLabelText("Instructions"), { target: { value: "Do it" } });
    await waitFor(() =>
      expect((screen.getByLabelText("Handle") as HTMLInputElement).value).toBe("fresh")
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    expect(lastCall(c)[2]).toMatchObject({ create: true });
    await waitFor(() => expect(vi.mocked(c.editor.suggestName)).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("exists")).toBeNull();
  });
});

describe("an occurrence that did not run", () => {
  const missed = {
    code: "missed",
    text: "The scheduled time passed without a run.",
    at: new Date(2026, 10, 13, 8, 0).getTime()
  };
  const due = {
    kind: "schedule" as const,
    dueSince: new Date(2026, 10, 13, 8, 0).toISOString(),
    attempts: 1,
    nextAttemptAt: new Date(2026, 10, 13, 8, 7).toISOString()
  };

  it("words it on the row and in the editor, with the way to the check", async () => {
    const { c } = renderPage({
      listing: { projectId: "p1", agents: [{ ...morning, didNotRun: missed }] }
    });
    expect(screen.getByText(/Did not run at .* — The scheduled time passed/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    // The editor opens on the readiness check, which runs on arrival.
    await waitFor(() => expect(c.onCheck).toHaveBeenCalled());
    expect(screen.getAllByText(/Did not run at/).length).toBeGreaterThan(0);
  });

  it("gives way to a due occurrence that waits to start", () => {
    renderPage({
      listing: { projectId: "p1", agents: [{ ...morning, didNotRun: missed, pending: [due] }] }
    });
    expect(screen.queryByText(/Did not run at/)).toBeNull();
    expect(screen.getByText(/Due since/)).toBeDefined();
  });
});

describe("home project", () => {
  const garden = { id: "garden", name: "Garden", icon: "folder", color: "teal" };
  const kitchen = { id: "kitchen", name: "Kitchen", icon: "folder", color: "orange" };
  const inGarden: AgentView = {
    ...morning,
    name: "beans",
    title: "Bean watering",
    homeProjectId: "garden",
    homeProjectName: "Garden"
  };
  const inKitchen: AgentView = {
    ...morning,
    name: "stock",
    title: "Stock check",
    homeProjectId: "kitchen",
    homeProjectName: "Kitchen"
  };
  const free: AgentView = {
    ...morning,
    name: "digest",
    title: "Daily digest",
    homeProjectId: null
  };

  it("tags each row with its project, and nothing for one without a project", () => {
    renderPage({
      homes: [garden, kitchen],
      listing: { projectId: null, all: true, agents: [inGarden, free] }
    });
    const gardenRow = screen.getByRole("button", { name: "Bean watering" });
    expect(within(gardenRow).getByText("Garden")).toBeDefined();
    const freeRow = screen.getByRole("button", { name: "Daily digest" });
    expect(within(freeRow).queryByText("No project")).toBeNull();
  });

  it("filters by project only while automations of more than one home exist", () => {
    renderPage({
      homes: [garden, kitchen],
      listing: {
        projectId: null,
        all: true,
        agents: [inGarden, { ...inGarden, name: "b2", title: "Second" }]
      }
    });
    expect(screen.queryByRole("button", { name: "Project" })).toBeNull();
    cleanup();
    renderPage({
      homes: [garden, kitchen],
      listing: { projectId: null, all: true, agents: [inGarden, inKitchen, free] }
    });
    fireEvent.click(screen.getByRole("button", { name: "Project" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Kitchen" }));
    expect(screen.getByRole("button", { name: "Stock check" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Bean watering" })).toBeNull();
    // A new automation starts in the project the list is looking at.
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));
    expect(screen.getByRole("button", { name: "Project" }).textContent).toContain("Kitchen");
  });

  it("chooses the home in the editor, and offers 'every project' only with no project", async () => {
    const { c } = renderPage(
      { homes: [garden, kitchen], listing: { projectId: null, all: true, agents: [] } },
      {
        key: 1,
        kind: "new",
        prefill: { homeProjectId: "garden", handle: "new-one", prompt: "Do it" }
      }
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Project" })).toBeDefined());
    expect(screen.queryByRole("switch", { name: "Use in every project" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Project" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /No project/ }));
    const every = screen.getByRole("switch", { name: "Use in every project" });
    expect(every.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(every);
    await clickSave();
    await waitFor(() => expect(c.onSave).toHaveBeenCalled());
    const saved = vi.mocked(c.onSave).mock.calls[0]?.[0];
    expect(saved).toMatchObject({ scope: "user", homeProjectId: null });
  });

  it("has no project row in the code runtime", () => {
    renderPage(
      { homes: null, codeInFront: true },
      { key: 1, kind: "new", prefill: { handle: "x", prompt: "p" } }
    );
    expect(screen.queryByRole("button", { name: "Project" })).toBeNull();
  });
});
