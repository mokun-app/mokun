import { describe, expect, it } from "vitest";
import {
  agentsBadgeCount,
  diagnosticPillText,
  diagnosticText,
  didNotRunText,
  grantLabelOf,
  libraryFileName,
  ledgerReasonText,
  missedText,
  parseLedgerReason,
  pendingLineText,
  runHasChat,
  runProblemParts,
  runStartText,
  runDetailText,
  runDurationText,
  runStatusText,
  runStatusTone,
  runWhenText,
  waitingToolText
} from "./agent-inbox.js";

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
        reason: "Folder missing",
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

describe("problems in words", () => {
  it("words each preflight fact and never shows an unknown code", () => {
    expect(diagnosticText({ code: "mcp_not_connected", subject: "linear" })).toBe(
      "linear is not connected."
    );
    expect(diagnosticText({ code: "script_not_granted", subject: "df -h" })).toBe(
      "The command df -h is not allowed yet."
    );
    expect(diagnosticText({ code: "folder_missing", subject: "/in" })).toBe(
      "The folder /in does not exist."
    );
    expect(diagnosticText({ code: "agent_busy", subject: "digest" })).toBe(
      "digest is already running or waiting for you."
    );
    const unknown = diagnosticText({ code: "disk_on_fire", subject: "/dev/a" });
    expect(unknown).toBe("Something stops this automation from starting.");
    expect(unknown).not.toContain("disk_on_fire");
  });

  it("shortens a row's pill to the first problem and a count", () => {
    const one = { code: "model_no_endpoint", subject: "" };
    const two = { code: "mcp_not_connected", subject: "linear" };
    expect(diagnosticPillText([])).toBe("");
    expect(diagnosticPillText([one])).toBe("No model is set up.");
    expect(diagnosticPillText([one, two])).toBe("No model is set up. (+1)");
  });

  it("prefers the preflight's facts over the raw reason and adds a failed delivery", () => {
    expect(
      runProblemParts({
        reason: "mcp_not_connected:linear",
        problems: [{ code: "mcp_not_connected", subject: "linear" }],
        deliveryError: "disk full"
      })
    ).toEqual(["linear is not connected.", "Not saved as a file: disk full"]);
    expect(runProblemParts({ reason: "boom" })).toEqual(["boom"]);
    // The inbox already folds the delivery error into `reason`: it is said once.
    expect(runProblemParts({ reason: "disk full", deliveryError: "disk full" })).toEqual([
      "disk full"
    ]);
  });

  it("names the delivered file in a run's detail line", () => {
    const line = runDetailText({
      trigger: "schedule",
      startedAt: 1,
      quiet: false,
      deliveredFile: "library/agent-runs/morning/2026-11-06.md"
    });
    expect(line).toContain("Saved as 2026-11-06.md");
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

  it("words the needs-trust preflight fact", () => {
    expect(diagnosticText({ code: "needs_trust", subject: "" })).toBe(
      "The automation file has not been trusted yet."
    );
  });
});

describe("run reasons and skips", () => {
  it("words a run the user removed from the queue", () => {
    expect(runProblemParts({ reason: "queue_removed" })).toEqual([
      "Removed from the queue before it started."
    ]);
  });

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

describe("ledger reasons", () => {
  it("splits a `code:subject; code:subject` list and a bare code", () => {
    expect(parseLedgerReason("model_unreachable:lan; mcp_not_connected:Linear Beta")).toEqual([
      { code: "model_unreachable", subject: "lan" },
      { code: "mcp_not_connected", subject: "Linear Beta" }
    ]);
    expect(parseLedgerReason("agent_busy")).toEqual([{ code: "agent_busy", subject: "" }]);
    expect(parseLedgerReason("folder_missing:C:\\Data\\In")).toEqual([
      { code: "folder_missing", subject: "C:\\Data\\In" }
    ]);
  });

  it("words the codes the runtime refuses a run with, and never shows an unknown one", () => {
    expect(ledgerReasonText("mcp_not_connected:linear")).toBe("linear is not connected.");
    expect(ledgerReasonText("folder_missing:/data/in")).toBe("The folder /data/in does not exist.");
    expect(ledgerReasonText("lane_busy")).toBe(
      "Another background run is using the model right now."
    );
    expect(ledgerReasonText("agent_busy")).toBe(
      "This automation is already running or waiting for you."
    );
    expect(ledgerReasonText("something_new:x")).toBe(
      "Something stops this automation from starting."
    );
  });

  it("words a missed slot by prefix, with its cause when there is one", () => {
    expect(missedText("missed")).toBe("Missed, not made up");
    expect(missedText("missed:model_unreachable:lan")).toBe(
      "Missed: The model lan cannot be reached."
    );
    expect(missedText("missed:novel_cause")).toBe(
      "Missed: Something stops this automation from starting."
    );
    expect(missedText("missedness")).toBeNull();
    expect(missedText("queue_removed")).toBeNull();
    expect(runProblemParts({ reason: "missed:agent_busy" })).toEqual([
      "Missed: This automation is already running or waiting for you."
    ]);
  });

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

  it("words the occurrence and why, for the codes the runtime reports", () => {
    expect(didNotRunText({ code: "missed", at }, now)).toBe(
      "Did not run at 8:00 AM — The scheduled time passed without a run."
    );
    expect(didNotRunText({ code: "start_failed", at }, now)).toBe(
      "Did not run at 8:00 AM — The run could not be started."
    );
    expect(didNotRunText({ code: "model_unreachable", subject: "qwen", at }, now)).toBe(
      "Did not run at 8:00 AM — The model qwen cannot be reached."
    );
    expect(didNotRunText({ code: "lane_busy", at }, now)).toContain("Another background run");
  });

  it("reads a code it does not know as the generic sentence, never as the code or its subject", () => {
    const text = didNotRunText({ code: "from_the_future", subject: "secret", at }, now);
    expect(text).toBe("Did not run at 8:00 AM — Something stops this automation from starting.");
  });

  it("does not show a subject the code's wording has no place for", () => {
    expect(didNotRunText({ code: "missed", subject: "not-for-people", at }, now)).not.toContain(
      "not-for-people"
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
          reason: "model_unreachable:lan"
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
