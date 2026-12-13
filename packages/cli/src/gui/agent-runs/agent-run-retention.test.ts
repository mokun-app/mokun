import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { AgentRunLedger } from "./agent-run-ledger.js";
import { applyRunRetention } from "./agent-run-retention.js";

describe("applyRunRetention", () => {
  it("archives the 51st never-opened finished run and leaves opened, running and skipped ones", async () => {
    const ledger = new AgentRunLedger(await makeTempDir("mokun-retention-"));
    const base = { agent: "digest", projectRoot: "/p", trigger: "schedule" as const };
    for (let i = 0; i < 51; i++) {
      ledger.start({ ...base, sessionId: `run-${i}`, startedAt: 1_000 + i, status: "completed" });
    }
    ledger.start({ ...base, sessionId: "live", startedAt: 10, status: "running" });
    ledger.recordSkipped({
      projectRoot: "/p",
      agent: "digest",
      trigger: "schedule",
      reason: "x",
      now: 5
    });
    ledger.update("run-0", { openedAt: 99 });
    ledger.start({ ...base, sessionId: "run-extra", startedAt: 2_000, status: "completed" });

    const archived = applyRunRetention(ledger);

    // 52 finished runs: the two oldest are beyond 50; run-0 was opened, so only run-1 goes.
    expect(archived).toEqual(["run-1"]);
    expect(ledger.get("run-1")?.archived).toBe(true);
    expect(applyRunRetention(ledger)).toEqual([]);
  });
});
