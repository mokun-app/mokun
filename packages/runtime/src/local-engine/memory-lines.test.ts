import { utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { MemoryLines, programStamp } from "./memory-lines.js";
import type { MemoryLine } from "./memory-plan.js";

const need = (contextMiB: number) => ({ modelMiB: 4_000, contextMiB, computeMiB: 300 });
const LINE: MemoryLine = {
  shortTokens: 16_384,
  short: need(500),
  longTokens: 131_072,
  long: need(4_000),
  tableMiB: 0,
  readMiB: 4_000
};

describe("MemoryLines", () => {
  it("still knows an estimate after a restart", async () => {
    const file = path.join(makeTempDirSync("memory-lines-"), "lines.json");
    const lines = new MemoryLines(file);
    expect(lines.get("finch")).toBeUndefined();
    await lines.put("finch", LINE);
    await lines.put("wren", { ...LINE, loadedTableMiB: 900 });
    const again = new MemoryLines(file);
    expect(again.get("finch")).toEqual(LINE);
    expect(again.get("wren")?.loadedTableMiB).toBe(900);
  });

  it("starts over with a file it cannot read", async () => {
    const file = path.join(makeTempDirSync("memory-lines-"), "lines.json");
    writeFileSync(file, JSON.stringify({ schemaVersion: 1, data: { finch: { shortTokens: 1 } } }));
    const lines = new MemoryLines(file);
    expect(lines.get("finch")).toBeUndefined();
    await lines.put("finch", LINE);
    expect(new MemoryLines(file).get("finch")).toEqual(LINE);
  });

  it("tells one build of the estimator from another", () => {
    const program = path.join(makeTempDirSync("memory-lines-"), "estimator");
    writeFileSync(program, "one");
    const stamp = programStamp(program);
    expect(programStamp(program)).toBe(stamp);
    utimesSync(program, new Date(0), new Date(0));
    expect(programStamp(program)).not.toBe(stamp);
    expect(programStamp(`${program}-gone`)).toBe("");
  });
});
