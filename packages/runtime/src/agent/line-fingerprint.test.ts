import { describe, expect, it } from "vitest";

import {
  changedLineCount,
  countTextLines,
  fingerprintLines,
  lineBaselineOf
} from "./line-fingerprint.js";
import { LoopTurnFileLedger } from "./orchestrator/loop-turn/loop-turn-file-ledger.js";

describe("line fingerprint", () => {
  it("counts duplicate lines as a multiset", () => {
    const before = fingerprintLines("x\nx\ny");
    expect(changedLineCount(before, fingerprintLines("x\ny"))).toBe(1);
    expect(changedLineCount(before, fingerprintLines("x\nx\nx\ny"))).toBe(1);
    expect(changedLineCount(before, before)).toBe(0);
  });

  it("treats CRLF and LF alike and ignores the final newline", () => {
    expect(changedLineCount(fingerprintLines("a\r\nb\r\n"), fingerprintLines("a\nb"))).toBe(0);
  });

  it("keeps the physical line count for the god-file comparison", () => {
    expect(countTextLines("a\nb\n")).toBe(3);
    expect(lineBaselineOf("a\nb\n").lines).toBe(3);
    expect(lineBaselineOf(null).lines).toBe(0);
  });
});

describe("session file baseline", () => {
  it("stores count and fingerprint before the first write and keeps it", () => {
    const ledger = new LoopTurnFileLedger();
    ledger.noteSessionFileWriteBaseline("src/a.ts", "one\ntwo\nthree");
    ledger.noteSessionFileWriteBaseline("src/a.ts", "rewritten");
    ledger.noteSessionFileWriteBaseline("src/new.ts", null);
    expect(ledger.sessionFileLineBaseline.get("src/a.ts")?.fingerprint.length).toBe(3);
    expect(ledger.sessionFileLineCounts().get("src/a.ts")).toBe(3);
    expect(ledger.sessionFileLineCounts().get("src/new.ts")).toBe(0);
    expect(ledger.sessionCreatedPaths.has("src/new.ts")).toBe(true);
  });
});
