import { describe, expect, it } from "vitest";
import { newRunEndLedger, runEndKey, takeRunEndNotifications } from "./agent-run-notifications.js";
import type { AgentRunEndView } from "./agent-run-facts.js";

const end = (sessionId: string, endedAt: number, extra: Partial<AgentRunEndView> = {}) => ({
  sessionId,
  agent: "digest",
  title: "Morning digest",
  projectId: "p1",
  status: "completed" as const,
  endedAt,
  notifies: true,
  ...extra
});

describe("run end notifications", () => {
  it("takes the first status of a source as the baseline: runs that ended before never notify", () => {
    const ledger = newRunEndLedger();
    expect(takeRunEndNotifications(ledger, "chat", [end("a", 1), end("b", 2)], null)).toEqual([]);
    expect(takeRunEndNotifications(ledger, "chat", [end("a", 1), end("b", 2)], null)).toEqual([]);
  });

  it("notifies once for a run it has not seen, by session and end time", () => {
    const ledger = newRunEndLedger();
    takeRunEndNotifications(ledger, "chat", [end("a", 1)], null);
    const posted = takeRunEndNotifications(ledger, "chat", [end("b", 5), end("a", 1)], null);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      sessionId: "b",
      title: "Morning digest",
      event: "run_completed",
      focused: false
    });
    expect(takeRunEndNotifications(ledger, "chat", [end("b", 5), end("a", 1)], null)).toEqual([]);
    // The same session ending again (a persistent run chat) is another end.
    expect(takeRunEndNotifications(ledger, "chat", [end("b", 9)], null)).toHaveLength(1);
  });

  it("follows the runtime's verdict: a quiet or muted run is remembered but not posted", () => {
    const ledger = newRunEndLedger();
    takeRunEndNotifications(ledger, "chat", [], null);
    expect(
      takeRunEndNotifications(ledger, "chat", [end("q", 3, { notifies: false })], null)
    ).toEqual([]);
    expect(ledger.seen.has(runEndKey({ sessionId: "q", endedAt: 3 }))).toBe(true);
  });

  it("posts a failure as a failure and marks the chat on screen as focused", () => {
    const ledger = newRunEndLedger();
    takeRunEndNotifications(ledger, "chat", [], null);
    const [posted] = takeRunEndNotifications(
      ledger,
      "chat",
      [end("f", 4, { status: "failed" })],
      "f"
    );
    expect(posted).toMatchObject({ event: "run_failed", focused: true });
  });

  it("posts a run listed by two statuses once, and baselines each source on its own", () => {
    const ledger = newRunEndLedger();
    takeRunEndNotifications(ledger, "chat", [], null);
    expect(takeRunEndNotifications(ledger, "chat", [end("x", 8)], null)).toHaveLength(1);
    // The background runtime's first status lists the same run, and an older one: nothing posts.
    expect(
      takeRunEndNotifications(ledger, "background", [end("x", 8), end("old", 1)], null)
    ).toEqual([]);
    expect(takeRunEndNotifications(ledger, "background", [end("y", 12)], null)).toHaveLength(1);
  });

  it("remembers which sessions are unattended agent runs", () => {
    const ledger = newRunEndLedger();
    takeRunEndNotifications(ledger, "chat", [end("a", 1)], null);
    expect(ledger.sessions.has("a")).toBe(true);
  });
});
