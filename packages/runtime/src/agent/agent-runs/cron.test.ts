import { describe, expect, it } from "vitest";

import { cronNext, cronPrevious, parseCron, parseCronCached, type CronExpr } from "./cron.js";

function expr(source: string): CronExpr {
  const parsed = parseCron(source);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.expr;
}
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

describe("parseCron", () => {
  it("reads lists, ranges and steps", () => {
    const e = expr("0,30 8-10 */10 1,6 1-5");
    expect(e.minutes).toEqual([0, 30]);
    expect(e.hours).toEqual([8, 9, 10]);
    expect([...e.daysOfMonth]).toEqual([1, 11, 21, 31]);
    expect([...e.months]).toEqual([1, 6]);
    expect([...e.daysOfWeek]).toEqual([1, 2, 3, 4, 5]);
    expect(expr("5/20 * * * 7").minutes).toEqual([5, 25, 45]);
    expect([...expr("0 0 * * 7").daysOfWeek]).toEqual([0]);
  });

  it.each([
    ["* * * *", /five fields/],
    ["60 * * * *", /outside/],
    ["* 24 * * *", /outside/],
    ["* * 0 * *", /outside/],
    ["*/0 * * * *", /step/],
    ["5-2 * * * *", /outside/],
    ["a * * * *", /not valid/],
    ["0 0 30 2 *", /never fires/]
  ])("rejects %s", (source, reason) => {
    const parsed = parseCron(source);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.reason).toMatch(reason);
  });
});

describe("cron occurrences", () => {
  const at = (s: string) => Date.parse(s);

  it("finds the next and previous instant in UTC", () => {
    const e = expr("30 8 * * 1-5");
    expect(iso(cronNext(e, at("2026-11-06T09:00:00Z"), "UTC"))).toBe("2026-11-09T08:30:00.000Z");
    expect(iso(cronPrevious(e, at("2026-11-09T08:30:00Z"), "UTC"))).toBe(
      "2026-11-09T08:30:00.000Z"
    );
    expect(iso(cronPrevious(e, at("2026-11-09T08:29:00Z"), "UTC"))).toBe(
      "2026-11-06T08:30:00.000Z"
    );
  });

  it("matches a day by month day or weekday when both are restricted", () => {
    const e = expr("0 12 13 * 5");
    expect(iso(cronNext(e, at("2026-11-01T00:00:00Z"), "UTC"))).toBe("2026-11-06T12:00:00.000Z");
    expect(iso(cronNext(e, at("2026-11-06T12:00:00Z"), "UTC"))).toBe("2026-11-13T12:00:00.000Z");
  });

  it("finds 29 February", () => {
    expect(iso(cronNext(expr("0 0 29 2 *"), at("2026-11-01T00:00:00Z"), "UTC"))).toBe(
      "2028-02-29T00:00:00.000Z"
    );
  });

  it("uses local time and the schedule DST rule", () => {
    const e = expr("30 2 * * *");
    // 2026-03-29 02:30 does not exist in Berlin: it fires at 03:30 local (01:30Z).
    expect(iso(cronNext(e, at("2026-03-28T12:00:00Z"), "Europe/Berlin"))).toBe(
      "2026-03-29T01:30:00.000Z"
    );
    // 2026-10-25 02:30 occurs twice: first pass only (00:30Z).
    expect(iso(cronNext(e, at("2026-10-24T12:00:00Z"), "Europe/Berlin"))).toBe(
      "2026-10-25T00:30:00.000Z"
    );
    expect(iso(cronNext(e, at("2026-10-25T00:30:00Z"), "Europe/Berlin"))).toBe(
      "2026-10-26T01:30:00.000Z"
    );
  });
});

describe("Vixie day matching", () => {
  const days = (source: string, from: string, count: number): string[] => {
    const e = expr(source);
    const out: string[] = [];
    for (let after = Date.parse(from); out.length < count; ) {
      const next = cronNext(e, after, "UTC");
      if (next === null) break;
      out.push(new Date(next).toISOString().slice(0, 10));
      after = next;
    }
    return out;
  };

  it("treats a starred step in day-of-month as a star: both day fields must match", () => {
    // 2026-11-02 is a Monday; Mondays that are odd days of the month.
    expect(days("0 8 */2 * 1", "2026-11-01T00:00:00Z", 3)).toEqual([
      "2026-11-09",
      "2026-11-23",
      "2026-12-07"
    ]);
    expect(expr("0 8 */2 * 1").anyDayOfMonth).toBe(true);
  });

  it("keeps either-or when neither day field is starred", () => {
    expect(days("0 8 15 * 1", "2026-11-01T00:00:00Z", 4)).toEqual([
      "2026-11-02",
      "2026-11-09",
      "2026-11-15",
      "2026-11-16"
    ]);
  });
});

describe("cron search span and cache", () => {
  it("finds 29 February 2104 from 2097 (2100 is no leap year)", () => {
    expect(iso(cronNext(expr("0 0 29 2 *"), Date.parse("2097-01-01T00:00:00Z"), "UTC"))).toBe(
      "2104-02-29T00:00:00.000Z"
    );
    expect(iso(cronPrevious(expr("0 0 29 2 *"), Date.parse("2103-12-31T00:00:00Z"), "UTC"))).toBe(
      "2096-02-29T00:00:00.000Z"
    );
  });

  it("answers repeatedly from a bounded least-recently-used cache", () => {
    const first = parseCronCached("0 0 1 1 *");
    expect(parseCronCached("0 0 1 1 *")).toBe(first);
    expect(parseCronCached("nonsense")).toBeNull();
    for (let i = 0; i < 600; i++) parseCronCached(`${i % 60} ${i % 24} ${(i % 28) + 1} * *`);
    expect(parseCronCached("0 0 1 1 *")).not.toBe(first);
  });
});
