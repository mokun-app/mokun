import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { EVIDENCE_DIFF_LOG_ENTRY, appendEvidenceDiffLine } from "./diff-recorder.js";
import { projectStatePath } from "../../project-state/project-state-dir.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("appendEvidenceDiffLine", () => {
  it("appends timestamped lines to the soak log without throwing", async () => {
    const dir = makeTempDirSync("mokun-diff-");
    await appendEvidenceDiffLine(dir, "[SOAK] slice A");
    await appendEvidenceDiffLine(dir, "[SOAK] slice B");
    const log = readFileSync(projectStatePath(dir, EVIDENCE_DIFF_LOG_ENTRY), "utf8");
    expect(existsSync(path.join(dir, ".mokun"))).toBe(false);
    expect(log).toContain("slice A");
    expect(log).toContain("slice B");
    expect(log.trim().split("\n")).toHaveLength(2);
  });
});
