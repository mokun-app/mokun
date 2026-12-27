import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  agentsBadgeCount,
  diagnosticPillText,
  didNotRunText,
  grantLabelOf,
  libraryFileName,
  needsTrustProblem,
  pendingLineText,
  runHasChat,
  runStartText,
  runDetailText,
  runDurationText,
  runStatusText,
  runStatusTone,
  runWhenText,
  TRUST_PROBLEM_CODES,
  waitingToolText
} from "./agent-inbox.js";
import { readAgent, readAgentRun } from "./agents.js";

describe("agentsBadgeCount", () => {
  it("adds the runs that wait for an answer to the unread results", () => {
    const waiting = [{ sessionId: "w", agent: "a", title: "A", projectId: "" }];
    expect(agentsBadgeCount({ waiting, unreadCount: 3 })).toBe(4);
    expect(agentsBadgeCount({ waiting: [], unreadCount: 0 })).toBe(0);
  });
});

describe("labels", () => {
  it("prefers the runtime's label and falls back to the rule or tool name", () => {
    const agent = { grantLabels: [{ rule: "mcp__x__y", label: "Do Y" }] };
    expect(grantLabelOf(agent, "mcp__x__y")).toBe("Do Y");
    expect(grantLabelOf(agent, "shell:ls")).toBe("shell:ls");
    expect(grantLabelOf(null, "shell:ls")).toBe("shell:ls");
    expect(waitingToolText({ toolName: "t", toolLabel: "Tool" })).toBe("Tool");
    expect(waitingToolText({ toolName: "t" })).toBe("t");
    expect(waitingToolText({})).toBeNull();
  });
});

describe("run words", () => {
  const now = new Date(2026, 10, 9, 15, 0, 0);

  it("words the time by distance", () => {
    expect(runWhenText(new Date(2026, 10, 9, 8, 5).getTime(), now)).toMatch(/\d/);
    expect(runWhenText(new Date(2026, 10, 9, 8, 5).getTime(), now)).not.toContain(",");
    expect(runWhenText(new Date(2026, 10, 7, 8, 5).getTime(), now)).toContain(",");
    expect(runWhenText(new Date(2026, 9, 1, 8, 5).getTime(), now)).toContain(",");
  });

  it("formats the duration of a finished run only", () => {
    expect(runDurationText({ startedAt: 0, endedAt: 42_000 })).toMatch(/42/);
    expect(runDurationText({ startedAt: 0, endedAt: 180_000 })).toMatch(/3/);
    expect(runDurationText({ startedAt: 0 })).toBeNull();
  });

  it("joins how it started, when, how long and why", () => {
    const text = runDetailText(
      {
        trigger: "folder",
        startedAt: new Date(2026, 10, 9, 8, 5).getTime(),
        endedAt: new Date(2026, 10, 9, 8, 5, 30).getTime(),
        reasonText: "Folder missing",
        quiet: false
      },
      now
    );
    expect(text.startsWith("New files · ")).toBe(true);
    expect(text.endsWith(" · Folder missing")).toBe(true);
  });

  it("tones problems as danger and finished runs as success", () => {
    expect(runStatusTone({ status: "skipped", problem: true })).toBe("danger");
    expect(runStatusTone({ status: "completed" })).toBe("success");
    expect(runStatusTone({ status: "waiting" })).toBe("warning");
  });
});

/** Rows as the runtime sends them: facts with their sentences. */
const agentRow = readAgent({
  name: "digest",
  status: "needs_fix",
  statusLabel: "Needs a fix",
  diagnostics: [
    { code: "model_no_endpoint", subject: "tiny", text: "No server address is set." },
    { code: "mcp_not_connected", subject: "linear", text: "linear is not connected." }
  ],
  didNotRun: { code: "start_failed", at: 0, text: "The run could not be started." }
});

describe("the runtime's sentences", () => {
  it("shows the row pill as the first problem and a count", () => {
    const problems = agentRow?.diagnostics ?? [];
    expect(diagnosticPillText([])).toBe("");
    expect(diagnosticPillText(problems.slice(0, 1))).toBe("No server address is set.");
    expect(diagnosticPillText(problems)).toBe("No server address is set. (+1)");
    expect(agentRow).toMatchObject({ status: "needs_fix", statusLabel: "Needs a fix" });
  });

  it("puts a run's reason and delivered file into its detail line", () => {
    const run = readAgentRun({
      sessionId: "s",
      agent: "digest",
      trigger: "schedule",
      status: "failed",
      startedAt: 1,
      reasonText: "The folder /data/in does not exist.",
      reason: "folder_missing:/data/in",
      deliveredFile: "library/agent-runs/morning/2026-11-06.md"
    });
    const line = runDetailText(run!);
    expect(line).toContain(" · The folder /data/in does not exist. · ");
    expect(line).toContain("Saved as 2026-11-06.md");
    expect(line).not.toContain("folder_missing");
    expect(libraryFileName("a\\b\\c.md")).toBe("c.md");
  });

  it("words an external start", () => {
    expect(runStartText("external")).toBe("Started from outside");
  });
});

describe("unknown run status and trust fact", () => {
  it("words an unknown status neutrally and keeps its tone quiet", () => {
    expect(runStatusText("unknown")).toBe("Unknown status");
    expect(runStatusTone({ status: "unknown" } as never)).toBe("muted");
  });
});

describe("run reasons and skips", () => {
  it("says how many identical skips a record stands for", () => {
    const text = runDetailText({
      trigger: "schedule",
      startedAt: 1_700_000_000_000,
      quiet: false,
      skipCount: 4
    });
    expect(text).toContain("skipped 4 times");
    expect(
      runDetailText({ trigger: "schedule", startedAt: 1_700_000_000_000, quiet: false })
    ).not.toContain("skipped");
  });
});

describe("records with a chat", () => {
  it("knows which records have a chat", () => {
    expect(runHasChat({ status: "completed" })).toBe(true);
    expect(runHasChat({ status: "failed" })).toBe(true);
    expect(runHasChat({ status: "skipped" })).toBe(false);
    expect(runHasChat({ status: "blocked" })).toBe(false);
  });

  it("takes the wire's word on whether a chat exists, over the status", () => {
    expect(runHasChat({ status: "completed", hasChat: false })).toBe(false);
    expect(runHasChat({ status: "skipped", hasChat: true })).toBe(true);
  });
});

describe("didNotRunText", () => {
  const at = new Date(2026, 10, 13, 8, 0).getTime();
  const now = new Date(2026, 10, 13, 9, 0);

  it("says when and the runtime's sentence for why", () => {
    const didNotRun = agentRow?.didNotRun;
    expect(didNotRunText({ ...didNotRun!, at }, now)).toBe(
      "Did not run at 8:00 AM — The run could not be started."
    );
  });
});

describe("pendingLineText", () => {
  const now = new Date(2026, 10, 13, 9, 0);
  const at = (hour: number, minute: number): string =>
    new Date(2026, 10, 13, hour, minute).toISOString();

  it("reads due since · reason · next try", () => {
    const line = pendingLineText(
      [
        {
          kind: "schedule",
          dueSince: at(8, 0),
          attempts: 1,
          nextAttemptAt: at(9, 7),
          reasonText: "The model lan cannot be reached."
        }
      ],
      now
    );
    expect(line).toBe(
      `Due since ${runWhenText(Date.parse(at(8, 0)), now)} · The model lan cannot be reached. · next try ${runWhenText(Date.parse(at(9, 7)), now)}`
    );
  });

  it("skips the reason before the first attempt, counts files and the others", () => {
    const folder = {
      kind: "folder" as const,
      dueSince: at(8, 0),
      attempts: 0,
      nextAttemptAt: at(9, 1),
      fileCount: 4
    };
    const line = pendingLineText([folder, { ...folder, fileCount: 1 }], now);
    expect(line).toMatch(/^Files waiting since .* \(4\) · next try .* \(\+1\)$/);
    expect(pendingLineText([], now)).toBeNull();
  });
});

describe("needsTrustProblem", () => {
  it("branches on exactly the contract's preflight codes", () => {
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../contracts/agent-preflight-codes.json", import.meta.url),
        "utf8"
      )
    ) as { codes: string[] };
    expect(TRUST_PROBLEM_CODES).toEqual(contract.codes);
    for (const code of contract.codes) {
      expect(needsTrustProblem([{ code, subject: "", text: "" }])).toBe(true);
    }
    expect(needsTrustProblem([{ code: "missing_model", subject: "", text: "" }])).toBe(false);
  });
});
