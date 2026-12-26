import { describe, expect, it } from "vitest";
import {
  missedOccurrence,
  nextOccurrence,
  parseScheduleTrigger,
  type ScheduleTrigger
} from "./schedule.js";

const d = (iso: string) => new Date(iso);
const iso = (x: Date | null) => x?.toISOString() ?? null;
const daily = (at: string): ScheduleTrigger => ({ kind: "schedule", every: "day", at });

describe("parseScheduleTrigger", () => {
  it("accepts each shape and normalizes days", () => {
    expect(
      parseScheduleTrigger({
        kind: "schedule",
        every: "week",
        at: "09:30",
        days: ["thu", "mon", "mon"]
      })
    ).toEqual({
      ok: true,
      trigger: { kind: "schedule", every: "week", at: "09:30", days: ["mon", "thu"] }
    });
    expect(parseScheduleTrigger({ kind: "schedule", every: "hour", hours: 4 })).toEqual({
      ok: true,
      trigger: { kind: "schedule", every: "hour", at: "00:00", hours: 4 }
    });
  });

  it.each([
    [null],
    [{ kind: "folder" }],
    [{ kind: "schedule", every: "month", at: "08:00" }],
    [{ kind: "schedule", every: "day", at: "8:00" }],
    [{ kind: "schedule", every: "day", at: "24:00" }],
    [{ kind: "schedule", every: "day" }],
    [{ kind: "schedule", every: "day", at: "08:00", hours: 2 }],
    [{ kind: "schedule", every: "hour", at: "08:00", hours: 0 }],
    [{ kind: "schedule", every: "hour", at: "08:00", hours: 1.5 }],
    [{ kind: "schedule", every: "week", at: "08:00" }],
    [{ kind: "schedule", every: "week", at: "08:00", days: ["funday"] }],
    [{ kind: "schedule", every: "day", at: "08:00", days: ["mon"] }]
  ])("rejects %j with a diagnostic", (raw) => {
    const r = parseScheduleTrigger(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.diagnostic).toMatch(/^schedule trigger: /);
  });
});

describe("nextOccurrence", () => {
  it("is strictly after the reference", () => {
    expect(iso(nextOccurrence(daily("08:00"), d("2026-11-06T08:00:00Z"), "UTC"))).toBe(
      "2026-11-07T08:00:00.000Z"
    );
    expect(iso(nextOccurrence(daily("08:00"), d("2026-11-06T07:59:59.999Z"), "UTC"))).toBe(
      "2026-11-06T08:00:00.000Z"
    );
  });

  it("keeps Berlin wall-clock across spring forward and fall back", () => {
    const t = daily("08:00");
    expect(iso(nextOccurrence(t, d("2026-03-28T08:00:00Z"), "Europe/Berlin"))).toBe(
      "2026-03-29T06:00:00.000Z"
    );
    expect(iso(nextOccurrence(t, d("2026-10-24T07:00:00Z"), "Europe/Berlin"))).toBe(
      "2026-10-25T07:00:00.000Z"
    );
  });

  it("moves a nonexistent 02:30 to 03:30 once (Berlin, New York)", () => {
    const t = daily("02:30");
    const berlin = nextOccurrence(t, d("2026-03-28T12:00:00Z"), "Europe/Berlin");
    expect(iso(berlin)).toBe("2026-03-29T01:30:00.000Z");
    expect(iso(nextOccurrence(t, berlin!, "Europe/Berlin"))).toBe("2026-03-30T00:30:00.000Z");
    const ny = nextOccurrence(t, d("2026-03-07T12:00:00Z"), "America/New_York");
    expect(iso(ny)).toBe("2026-03-08T07:30:00.000Z");
    expect(iso(nextOccurrence(t, ny!, "America/New_York"))).toBe("2026-03-09T06:30:00.000Z");
  });

  it("fires an ambiguous time on its first pass only", () => {
    const berlin = nextOccurrence(daily("02:30"), d("2026-10-24T12:00:00Z"), "Europe/Berlin");
    expect(iso(berlin)).toBe("2026-10-25T00:30:00.000Z");
    expect(iso(nextOccurrence(daily("02:30"), berlin!, "Europe/Berlin"))).toBe(
      "2026-10-26T01:30:00.000Z"
    );
    const ny = nextOccurrence(daily("01:30"), d("2026-10-31T12:00:00Z"), "America/New_York");
    expect(iso(ny)).toBe("2026-11-01T05:30:00.000Z");
    expect(iso(nextOccurrence(daily("01:30"), ny!, "America/New_York"))).toBe(
      "2026-11-02T06:30:00.000Z"
    );
  });

  it("wraps weekday over the weekend", () => {
    const t: ScheduleTrigger = { kind: "schedule", every: "weekday", at: "08:00" };
    expect(iso(nextOccurrence(t, d("2026-11-06T08:00:00Z"), "Europe/Berlin"))).toBe(
      "2026-11-09T07:00:00.000Z"
    );
    expect(iso(nextOccurrence(t, d("2026-11-07T10:00:00Z"), "Europe/Berlin"))).toBe(
      "2026-11-09T07:00:00.000Z"
    );
  });

  it("picks the listed weekdays for week", () => {
    const t: ScheduleTrigger = {
      kind: "schedule",
      every: "week",
      at: "08:00",
      days: ["mon", "thu"]
    };
    expect(iso(nextOccurrence(t, d("2026-11-06T09:00:00Z"), "UTC"))).toBe(
      "2026-11-09T08:00:00.000Z"
    );
    expect(iso(nextOccurrence(t, d("2026-11-09T09:00:00Z"), "UTC"))).toBe(
      "2026-11-12T08:00:00.000Z"
    );
    expect(iso(nextOccurrence(t, d("2026-11-12T09:00:00Z"), "UTC"))).toBe(
      "2026-11-16T08:00:00.000Z"
    );
  });

  it("returns null for a week trigger without days", () => {
    expect(
      nextOccurrence(
        { kind: "schedule", every: "week", at: "08:00" },
        d("2026-11-06T09:00:00Z"),
        "UTC"
      )
    ).toBeNull();
  });

  it("runs an hour interval continuously across midnight", () => {
    const t: ScheduleTrigger = { kind: "schedule", every: "hour", at: "08:00", hours: 5 };
    const seen: string[] = [];
    let cur = d("2026-11-06T20:00:00Z");
    for (let i = 0; i < 4; i++) {
      cur = nextOccurrence(t, cur, "UTC")!;
      seen.push(cur.toISOString());
    }
    expect(seen).toEqual([
      "2026-11-06T23:00:00.000Z",
      "2026-11-07T04:00:00.000Z",
      "2026-11-07T08:00:00.000Z",
      "2026-11-07T13:00:00.000Z"
    ]);
  });

  it("anchors the hour minute to local time in a half-hour zone", () => {
    const t: ScheduleTrigger = { kind: "schedule", every: "hour", at: "00:30" };
    expect(iso(nextOccurrence(t, d("2026-11-06T10:00:00Z"), "Asia/Kolkata"))).toBe(
      "2026-11-06T11:00:00.000Z"
    );
  });

  it("does not double an hourly run in the spring-forward gap", () => {
    const t: ScheduleTrigger = { kind: "schedule", every: "hour", at: "00:00" };
    const first = nextOccurrence(t, d("2026-03-29T00:30:00Z"), "Europe/Berlin");
    expect(iso(first)).toBe("2026-03-29T01:00:00.000Z");
    expect(iso(nextOccurrence(t, first!, "Europe/Berlin"))).toBe("2026-03-29T02:00:00.000Z");
  });
});

describe("missedOccurrence", () => {
  const t = daily("08:00");
  const last = d("2026-11-03T08:00:00Z");

  it("runs only the latest missed occurrence and lists older ones", () => {
    const m = missedOccurrence(t, last, d("2026-11-06T09:00:00Z"), "UTC")!;
    expect(iso(m.occurrence)).toBe("2026-11-06T08:00:00.000Z");
    expect(m.skipped.map(iso)).toEqual(["2026-11-04T08:00:00.000Z", "2026-11-05T08:00:00.000Z"]);
    expect(m.truncated).toBe(false);
  });

  it("counts an occurrence exactly at now, not one just before it", () => {
    expect(iso(missedOccurrence(t, last, d("2026-11-06T08:00:00Z"), "UTC")!.occurrence)).toBe(
      "2026-11-06T08:00:00.000Z"
    );
    const m = missedOccurrence(t, last, d("2026-11-06T07:59:59.999Z"), "UTC")!;
    expect(iso(m.occurrence)).toBe("2026-11-05T08:00:00.000Z");
    expect(m.skipped.map(iso)).toEqual(["2026-11-04T08:00:00.000Z"]);
  });

  it("finds nothing without a previous run or a missed occurrence", () => {
    expect(missedOccurrence(t, null, d("2026-11-06T09:00:00Z"), "UTC")).toBeNull();
    expect(
      missedOccurrence(t, d("2026-11-06T08:00:00Z"), d("2026-11-06T09:00:00Z"), "UTC")
    ).toBeNull();
    expect(
      missedOccurrence(t, d("2026-11-06T07:00:00Z"), d("2026-11-06T07:30:00Z"), "UTC")
    ).toBeNull();
  });

  it("treats a last run exactly on an occurrence as handled", () => {
    const m = missedOccurrence(t, last, d("2026-11-04T08:00:00Z"), "UTC")!;
    expect(iso(m.occurrence)).toBe("2026-11-04T08:00:00.000Z");
    expect(m.skipped).toEqual([]);
  });

  it("caps the skipped list on a long outage", () => {
    const hourly: ScheduleTrigger = { kind: "schedule", every: "hour", at: "00:00" };
    const m = missedOccurrence(
      hourly,
      d("2026-01-01T00:00:00Z"),
      d("2026-11-06T09:30:00Z"),
      "UTC"
    )!;
    expect(iso(m.occurrence)).toBe("2026-11-06T09:00:00.000Z");
    expect(m.skipped).toHaveLength(200);
    expect(m.truncated).toBe(true);
  });

  it("catches up a missed weekend-wrapped weekday run", () => {
    const wd: ScheduleTrigger = { kind: "schedule", every: "weekday", at: "08:00" };
    const m = missedOccurrence(wd, d("2026-11-05T08:00:00Z"), d("2026-11-09T12:00:00Z"), "UTC")!;
    expect(iso(m.occurrence)).toBe("2026-11-09T08:00:00.000Z");
    expect(m.skipped.map(iso)).toEqual(["2026-11-06T08:00:00.000Z"]);
  });
});

describe("once and cron schedules", () => {
  const once: ScheduleTrigger = { kind: "schedule", every: "once", at: "2026-11-10T09:15" };

  it("parses once with a local datetime and cron with five fields", () => {
    expect(
      parseScheduleTrigger({ kind: "schedule", every: "once", at: "2026-11-10 09:15" })
    ).toEqual({
      ok: true,
      trigger: once
    });
    expect(
      parseScheduleTrigger({ kind: "schedule", every: "once", at: "2026-02-30T09:15" }).ok
    ).toBe(false);
    expect(parseScheduleTrigger({ kind: "schedule", every: "once", at: "09:15" }).ok).toBe(false);
    expect(
      parseScheduleTrigger({ kind: "schedule", every: "cron", cron: " 0  8 * * 1-5 " })
    ).toEqual({ ok: true, trigger: { kind: "schedule", every: "cron", cron: "0 8 * * 1-5" } });
    for (const bad of [
      { every: "cron" },
      { every: "cron", cron: "61 * * * *" },
      { every: "cron", cron: "* * * * *", at: "08:00" },
      { every: "day", at: "08:00", cron: "* * * * *" }
    ]) {
      expect(parseScheduleTrigger({ kind: "schedule", ...bad }).ok).toBe(false);
    }
  });

  it("fires a once-slot exactly once and is then spent", () => {
    expect(iso(nextOccurrence(once, d("2026-11-01T00:00:00Z"), "UTC"))).toBe(
      "2026-11-10T09:15:00.000Z"
    );
    expect(nextOccurrence(once, d("2026-11-10T09:15:00Z"), "UTC")).toBeNull();
  });

  it("runs a missed once-slot at the next start however late, and never twice", () => {
    const last = d("2026-11-01T00:00:00Z");
    const late = missedOccurrence(once, last, d("2026-12-24T00:00:00Z"), "UTC");
    expect(iso(late?.occurrence ?? null)).toBe("2026-11-10T09:15:00.000Z");
    expect(late?.skipped).toEqual([]);
    expect(
      missedOccurrence(once, d("2026-11-10T09:15:00Z"), d("2026-12-24T00:00:00Z"), "UTC")
    ).toBeNull();
    expect(missedOccurrence(once, last, d("2026-11-09T00:00:00Z"), "UTC")).toBeNull();
  });

  it("catches up a cron slot like an interval schedule", () => {
    const cron: ScheduleTrigger = { kind: "schedule", every: "cron", cron: "0 8 * * *" };
    const missed = missedOccurrence(
      cron,
      d("2026-11-07T08:00:00Z"),
      d("2026-11-09T09:00:00Z"),
      "UTC"
    );
    expect(iso(missed?.occurrence ?? null)).toBe("2026-11-09T08:00:00.000Z");
    expect(missed?.skipped.map((x) => x.toISOString())).toEqual(["2026-11-08T08:00:00.000Z"]);
  });
});
