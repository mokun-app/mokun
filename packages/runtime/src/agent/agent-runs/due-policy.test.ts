import { describe, expect, it } from "vitest";

import {
  blockIsRetried,
  didNotRunOf,
  dueStep,
  expiredSlotReason,
  FILE_STABLE_MS,
  fileIsStable,
  FIRST_RETRY_MS,
  MAX_RETRY_MS,
  retryDelayMs,
  blockedUntilExpiry
} from "./due-policy.js";
import { hostTimeZone, noteHostTimeZone, onHostTimeZoneChange } from "./host-time-zone.js";
import { problemsAreTransient } from "./preflight.js";
import { missedOccurrence, slotIsFresh, type ScheduleTrigger } from "../sub-agent/schedule.js";
import { offsetAt, validTimeZone } from "../sub-agent/schedule-clock.js";

const d = (iso: string) => new Date(iso);

describe("slotIsFresh", () => {
  const cases: Array<[string, ScheduleTrigger, string, string]> = [
    // [label, trigger, slot, midpoint to the next regular occurrence]
    [
      "day",
      { kind: "schedule", every: "day", at: "08:00" },
      "2026-11-02T08:00:00Z",
      "2026-11-02T20:00:00Z"
    ],
    [
      "weekday",
      { kind: "schedule", every: "weekday", at: "08:00" },
      "2026-11-06T08:00:00Z",
      "2026-11-07T20:00:00Z"
    ],
    [
      "week",
      { kind: "schedule", every: "week", at: "08:00", days: ["mon"] },
      "2026-11-02T08:00:00Z",
      "2026-11-05T20:00:00Z"
    ],
    [
      "hour",
      { kind: "schedule", every: "hour", at: "00:00", hours: 2 },
      "2026-11-02T08:00:00Z",
      "2026-11-02T09:00:00Z"
    ],
    [
      "cron",
      { kind: "schedule", every: "cron", cron: "0 8 * * *" },
      "2026-11-02T08:00:00Z",
      "2026-11-02T20:00:00Z"
    ]
  ];

  it.each(cases)(
    "%s: runs up to the midpoint to the next run, records beyond it",
    (_l, trigger, slot, mid) => {
      const midpoint = d(mid).getTime();
      expect(slotIsFresh(trigger, d(slot), new Date(midpoint), "UTC")).toBe(true);
      expect(slotIsFresh(trigger, d(slot), new Date(midpoint + 1), "UTC")).toBe(false);
      expect(slotIsFresh(trigger, d(slot), d(slot), "UTC")).toBe(true);
    }
  );

  it("keeps a once slot fresh however late", () => {
    const once: ScheduleTrigger = { kind: "schedule", every: "once", at: "2026-11-02T08:00" };
    expect(slotIsFresh(once, d("2026-11-02T08:00:00Z"), d("2027-03-01T00:00:00Z"), "UTC")).toBe(
      true
    );
  });

  it("flags a three-weeks-late weekly run as missed, not as due", () => {
    const weekly: ScheduleTrigger = { kind: "schedule", every: "week", at: "08:00", days: ["mon"] };
    const m = missedOccurrence(
      weekly,
      d("2026-10-12T08:00:00Z"),
      d("2026-11-01T23:00:00Z"),
      "UTC"
    )!;
    expect(m.occurrence.toISOString()).toBe("2026-10-26T08:00:00.000Z");
    expect(m.fresh).toBe(false);
  });

  it("does not run a daily slot again just before the next regular one", () => {
    const daily: ScheduleTrigger = { kind: "schedule", every: "day", at: "08:00" };
    const m = missedOccurrence(daily, d("2026-11-01T08:00:00Z"), d("2026-11-02T23:50:00Z"), "UTC")!;
    expect(m.fresh).toBe(false);
  });
});

describe("retry and stability", () => {
  it("doubles from one tick up to the cap", () => {
    expect(retryDelayMs(1)).toBe(FIRST_RETRY_MS);
    expect(retryDelayMs(2)).toBe(2 * FIRST_RETRY_MS);
    expect(retryDelayMs(3)).toBe(4 * FIRST_RETRY_MS);
    expect(retryDelayMs(500)).toBe(MAX_RETRY_MS);
  });

  it("calls a file stable once the same size and mtime were seen a settle window apart", () => {
    const earlier = { size: 10, mtimeMs: 5, lookedAt: 1_000 };
    expect(fileIsStable(earlier, { size: 10, mtimeMs: 5 }, 1_000 + FILE_STABLE_MS)).toBe(true);
    expect(fileIsStable(earlier, { size: 10, mtimeMs: 5 }, 1_000 + FILE_STABLE_MS - 1)).toBe(false);
    expect(fileIsStable(earlier, { size: 11, mtimeMs: 5 }, 10_000)).toBe(false);
    expect(fileIsStable(earlier, { size: 10, mtimeMs: 6 }, 10_000)).toBe(false);
  });
});

describe("dueStep", () => {
  const down = {
    status: "blocked",
    reason: "model_unreachable:lan",
    problems: [{ code: "model_unreachable", subject: "lan" }]
  } as const;
  const trust = {
    status: "blocked",
    reason: "needs_trust:a",
    problems: [{ code: "needs_trust", subject: "a" }]
  } as const;

  it("finishes a start and keeps what a busy agent or a passing problem held back", () => {
    expect(dueStep({ status: "started" }, true)).toEqual({ action: "done" });
    expect(dueStep({ status: "deferred", reason: "agent_busy" }, true)).toEqual({
      action: "retry",
      reason: "agent_busy"
    });
    expect(dueStep({ status: "deferred", reason: "lane_busy" }, false)).toEqual({
      action: "retry",
      reason: "lane_busy"
    });
    expect(dueStep({ status: "refused" }, true)).toEqual({ action: "drop" });
    expect(dueStep(down, true)).toEqual({ action: "retry", reason: "model_unreachable:lan" });
  });

  it("drops a recurring slot a configuration problem blocks but keeps one with no later run", () => {
    expect(dueStep(trust, true)).toEqual({ action: "drop" });
    expect(dueStep(trust, false)).toEqual({ action: "retry", reason: "needs_trust:a" });
  });

  it("is transient only when every problem passes by itself", () => {
    expect(problemsAreTransient([])).toBe(false);
    expect(problemsAreTransient([{ code: "mcp_not_connected", subject: "x" }])).toBe(true);
    expect(
      problemsAreTransient([
        { code: "mcp_not_connected", subject: "x" },
        { code: "needs_trust", subject: "a" }
      ])
    ).toBe(false);
  });

  it("words an expired slot with its last cause", () => {
    expect(expiredSlotReason(undefined)).toBe("missed");
    expect(expiredSlotReason("agent_busy")).toBe("missed:agent_busy");
  });
});

describe("time zone", () => {
  it("validates a zone without throwing", () => {
    expect(validTimeZone("Europe/Berlin")).toBe("Europe/Berlin");
    expect(validTimeZone("Mars/Olympus")).toBeUndefined();
    expect(validTimeZone("")).toBeUndefined();
  });

  it("answers a different offset for each zone and follows the process zone without a name", () => {
    const instant = d("2026-07-01T12:00:00Z").getTime();
    expect(offsetAt(instant, "Asia/Tokyo")).toBe(9 * 3_600_000);
    expect(offsetAt(instant, "America/New_York")).toBe(-4 * 3_600_000);
    expect(offsetAt(instant, undefined)).toBe(-new Date(instant).getTimezoneOffset() * 60_000);
  });

  it("holds the latest valid zone a local client reported and announces a change once", () => {
    const heard: Array<string | undefined> = [];
    const off = onHostTimeZoneChange((zone) => heard.push(zone));
    expect(noteHostTimeZone("Europe/Berlin")).toBe(true);
    expect(noteHostTimeZone(["Europe/Berlin"])).toBe(false);
    expect(noteHostTimeZone("Not/AZone")).toBe(false);
    expect(noteHostTimeZone(undefined)).toBe(false);
    expect(noteHostTimeZone("Asia/Tokyo")).toBe(true);
    expect(hostTimeZone()).toBe("Asia/Tokyo");
    expect(heard).toEqual(["Europe/Berlin", "Asia/Tokyo"]);
    off();
  });
});

describe("blockIsRetried", () => {
  const down = [{ code: "model_unreachable", subject: "lan" }] as const;
  const trust = [{ code: "needs_trust", subject: "a" }] as const;
  it("agrees with dueStep: only an unattended start with a passing problem is kept unrecorded", () => {
    expect(blockIsRetried("schedule", down)).toBe(true);
    expect(blockIsRetried("folder", down)).toBe(true);
    expect(blockIsRetried("schedule", trust)).toBe(false);
    expect(blockIsRetried("external", down)).toBe(false);
    expect(blockIsRetried("mention", down)).toBe(false);
  });
});

describe("didNotRunOf", () => {
  it("reads the first cause of a blocked record", () => {
    expect(
      didNotRunOf({
        status: "blocked",
        error: "model_unreachable:lan",
        problems: [{ code: "model_unreachable", subject: "lan" }],
        startedAt: 5,
        scheduledFor: new Date(1_000).toISOString()
      })
    ).toEqual({ code: "model_unreachable", subject: "lan", at: 1_000 });
  });
  it("reads an expired slot's cause, bare or as a code:subject list", () => {
    const base = { status: "skipped", startedAt: 7 } as const;
    expect(didNotRunOf({ ...base, error: expiredSlotReason("lane_busy") })).toEqual({
      code: "lane_busy",
      at: 7
    });
    expect(
      didNotRunOf({ ...base, error: expiredSlotReason("model_unreachable:lan; folder_missing:/x") })
    ).toEqual({ code: "model_unreachable", subject: "lan", at: 7 });
    expect(didNotRunOf({ ...base, error: expiredSlotReason(undefined) })).toEqual({
      code: "missed",
      at: 7
    });
  });
  it("ignores a pause and runs that happened", () => {
    expect(didNotRunOf({ status: "skipped", error: "paused", startedAt: 1 })).toBeUndefined();
    expect(didNotRunOf({ status: "completed", startedAt: 1 })).toBeUndefined();
  });
});

describe("blockedUntilExpiry", () => {
  const due = { lastReason: "folder_missing:/volumes/a;b: c; mcp_not_connected:notes" };

  it("names the passing problems of a slot that was still being retried", () => {
    expect(blockedUntilExpiry({ ...due, nextAttemptAt: 1_000_000 }, 1_000_000)).toEqual([
      { code: "folder_missing", subject: "/volumes/a;b: c" },
      { code: "mcp_not_connected", subject: "notes" }
    ]);
  });

  it("is empty when nothing served the slot, or it waited or needs the user", () => {
    expect(blockedUntilExpiry({ ...due, nextAttemptAt: 0 }, 3_600_000)).toEqual([]);
    for (const lastReason of ["agent_busy", "needs_trust:daily", "start_failed"]) {
      expect(blockedUntilExpiry({ lastReason, nextAttemptAt: 0 }, 0)).toEqual([]);
    }
    expect(blockedUntilExpiry({ nextAttemptAt: 0 }, 0)).toEqual([]);
  });
});
