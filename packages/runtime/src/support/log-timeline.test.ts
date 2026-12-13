import { mkdir, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import {
  groupLogLines,
  mergeTimelineGroups,
  parseLogLineTimestamp,
  readLogTimeline,
  renderTimeline
} from "./log-timeline.js";

const T = (iso: string): number => Date.parse(iso);

describe("parseLogLineTimestamp", () => {
  it("reads the ISO prefix of a text line", () => {
    expect(parseLogLineTimestamp("2026-10-20T08:15:30.123Z pid=41 runtime started")).toBe(
      T("2026-10-20T08:15:30.123Z")
    );
    expect(parseLogLineTimestamp("2026-10-20T10:15:30+02:00 pid=41 runtime x")).toBe(
      T("2026-10-20T08:15:30Z")
    );
  });

  it("reads ts from a JSONL object, as ISO string or epoch ms", () => {
    expect(parseLogLineTimestamp('{"ts":"2026-10-20T08:15:30.000Z","msg":"x"}')).toBe(
      T("2026-10-20T08:15:30Z")
    );
    expect(parseLogLineTimestamp('{"ts":1760948130000,"msg":"x"}')).toBe(1760948130000);
  });

  it("treats unstamped, malformed and stamp-less JSON lines as unstamped", () => {
    expect(parseLogLineTimestamp("    at foo (bar.js:1:2)")).toBeNull();
    expect(parseLogLineTimestamp("{not json")).toBeNull();
    expect(parseLogLineTimestamp('{"msg":"no stamp"}')).toBeNull();
    expect(parseLogLineTimestamp("2026-10-20T08:15:30.123Zextra")).toBeNull();
  });
});

describe("groupLogLines", () => {
  it("keeps unstamped lines with the stamped line before them", () => {
    const groups = groupLogLines(
      [
        "2026-10-20T08:00:00.000Z pid=1 app first",
        "child output",
        "  stack frame",
        "2026-10-20T08:00:01.000Z pid=1 app second",
        ""
      ].join("\n"),
      0
    );
    expect(groups).toHaveLength(2);
    expect(groups[0]!.lines).toEqual([
      "2026-10-20T08:00:00.000Z pid=1 app first",
      "child output",
      "  stack frame"
    ]);
  });

  it("gives leading unstamped lines the fallback time", () => {
    const groups = groupLogLines("legacy line\n2026-10-20T08:00:00.000Z pid=1 app x", 42);
    expect(groups[0]).toEqual({ ts: 42, lines: ["legacy line"] });
  });
});

describe("mergeTimelineGroups", () => {
  it("orders by time and keeps equal stamps in input order", () => {
    const merged = mergeTimelineGroups([
      { ts: 5, lines: ["b1"] },
      { ts: 1, lines: ["a"] },
      { ts: 5, lines: ["b2"] }
    ]);
    expect(merged.map((group) => group.lines[0])).toEqual(["a", "b1", "b2"]);
  });
});

describe("readLogTimeline", () => {
  it("merges rotated files oldest first and filters to the window", async () => {
    const logDir = await makeTempDir("mokun-log-timeline-");
    const stamp = (min: number): string => `2026-10-20T08:${String(min).padStart(2, "0")}:00.000Z`;
    await writeFile(
      path.join(logDir, "runtime.log.2"),
      `${stamp(1)} pid=1 app too old\n${stamp(10)} pid=1 app in window a\n`
    );
    await writeFile(
      path.join(logDir, "runtime.log.1"),
      `${stamp(20)} pid=1 app in window b\ntrailing child output\n`
    );
    await writeFile(
      path.join(logDir, "runtime.log"),
      `{"ts":"${stamp(15)}","pid":2,"role":"app","msg":"jsonl between"}\n${stamp(59)} pid=1 app too new\n`
    );
    await writeFile(path.join(logDir, "other.log"), `${stamp(12)} pid=1 app ignored file\n`);

    const timeline = await readLogTimeline({
      logDir,
      sinceMs: T(stamp(5)),
      now: T(stamp(30))
    });

    expect(timeline.files).toEqual(["runtime.log.2", "runtime.log.1", "runtime.log"]);
    expect(renderTimeline(timeline).trimEnd().split("\n")).toEqual([
      `${stamp(10)} pid=1 app in window a`,
      `{"ts":"${stamp(15)}","pid":2,"role":"app","msg":"jsonl between"}`,
      `${stamp(20)} pid=1 app in window b`,
      "trailing child output"
    ]);
  });

  it("dates leading unstamped lines by the file's modification time", async () => {
    const logDir = await makeTempDir("mokun-log-timeline-");
    const file = path.join(logDir, "runtime.log");
    await writeFile(file, "legacy line without a stamp\n");
    const mtime = new Date("2026-10-20T08:10:00.000Z");
    await utimes(file, mtime, mtime);
    const timeline = await readLogTimeline({
      logDir,
      sinceMs: T("2026-10-20T08:00:00Z"),
      now: T("2026-10-20T09:00:00Z")
    });
    expect(renderTimeline(timeline)).toBe("legacy line without a stamp\n");
  });

  it("returns an empty timeline for a missing folder", async () => {
    const root = await makeTempDir("mokun-log-timeline-");
    await mkdir(path.join(root, "x"));
    const timeline = await readLogTimeline({
      logDir: path.join(root, "absent"),
      sinceMs: 0,
      now: Date.now()
    });
    expect(timeline).toEqual({ groups: [], files: [] });
  });
});
