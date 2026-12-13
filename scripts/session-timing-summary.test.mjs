import { describe, expect, it } from "vitest";
import { formatSummary, parseTimingLines, summarize } from "./session-timing-summary.mjs";

const SAMPLE = [
  "[session-timing] open.scope 12ms",
  "[gui-server] ready port=18789 boot_ms=2410",
  "noise line that is not a mark",
  "[session-timing] switch.total 34ms",
  "[session-timing] open.scope 48ms",
  "[session-timing] open.scope 20ms",
  "[session-timing] state.broadcast 5ms",
  "2026-10-15 17:33:00.123 Mokun[4193:8a1b] [session-timing] state.apply 18ms",
  "[session-timing] open.scope 60ms",
  "[gui-server] ready port=18790 boot_ms=1980"
].join("\n");

describe("parseTimingLines", () => {
  it("reads marks in order and ignores non-mark lines", () => {
    const { entries } = parseTimingLines(SAMPLE);
    expect(entries).toEqual([
      { op: "open.scope", ms: 12 },
      { op: "switch.total", ms: 34 },
      { op: "open.scope", ms: 48 },
      { op: "open.scope", ms: 20 },
      { op: "state.broadcast", ms: 5 },
      { op: "state.apply", ms: 18 },
      { op: "open.scope", ms: 60 }
    ]);
  });

  it("collects every boot_ms value", () => {
    expect(parseTimingLines(SAMPLE).bootMs).toEqual([2410, 1980]);
  });

  it("returns nothing for empty input", () => {
    expect(parseTimingLines("")).toEqual({ entries: [], bootMs: [] });
  });
});

describe("parseTimingLines (stamped and JSONL runtime log)", () => {
  const STAMPED = [
    "2026-10-20T08:15:30.123Z pid=18064 gui-server:chat [session-timing] open.scope 12ms start=2026-10-20T08:15:30.111Z session=abc",
    "2026-10-20T08:15:31.000Z pid=18064 gui-server:chat [gui-server] ready port=1 boot_ms=900",
    JSON.stringify({
      ts: "2026-10-20T08:15:32.000Z",
      pid: 18064,
      role: "gui-server:chat",
      tag: "session-timing",
      msg: "switch.total 34ms",
      session: "abc"
    }),
    JSON.stringify({
      ts: "2026-10-20T08:15:33.000Z",
      pid: 18064,
      role: "gui-server:chat",
      tag: "gui-server",
      msg: "ready port=2 boot_ms=700"
    }),
    "{not json",
    JSON.stringify({ tag: "other", msg: "list.scan 5ms" })
  ].join("\n");

  it("reads marks and boot times from both formats", () => {
    expect(parseTimingLines(STAMPED)).toEqual({
      entries: [
        { op: "open.scope", ms: 12 },
        { op: "switch.total", ms: 34 }
      ],
      bootMs: [900, 700]
    });
  });
});

describe("summarize", () => {
  it("computes the distribution per op", () => {
    const rows = summarize(parseTimingLines(SAMPLE).entries);
    const openScope = rows.find((row) => row.op === "open.scope");
    expect(openScope).toEqual({
      op: "open.scope",
      count: 4,
      min: 12,
      p50: 20,
      p95: 60,
      max: 60,
      total: 140
    });
  });

  it("orders ops by total time descending", () => {
    const rows = summarize(parseTimingLines(SAMPLE).entries);
    expect(rows.map((row) => row.op)).toEqual([
      "open.scope",
      "switch.total",
      "state.apply",
      "state.broadcast"
    ]);
  });

  it("is empty for no entries", () => {
    expect(summarize([])).toEqual([]);
  });
});

describe("formatSummary", () => {
  it("prints the boot line, a header and one row per op", () => {
    const { entries, bootMs } = parseTimingLines(SAMPLE);
    const text = formatSummary(summarize(entries), bootMs);
    expect(text).toContain("boot_ms: 2410, 1980");
    expect(text).toMatch(/op\s+count\s+min\s+p50\s+p95\s+max\s+total/);
    expect(text).toContain("open.scope");
  });

  it("explains how to enable the marks when none are present", () => {
    expect(formatSummary([], [])).toContain("MOKUN_SESSION_TIMING=1");
  });
});
