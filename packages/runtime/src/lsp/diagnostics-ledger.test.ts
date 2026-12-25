import { describe, expect, it } from "vitest";

import {
  DiagnosticsLedger,
  MAX_DIAGNOSTICS_GLOBAL,
  MAX_DIAGNOSTICS_PER_FILE,
  MAX_TRACKED_PUBLISHES
} from "./diagnostics-ledger.js";
import type { Diagnostic } from "../contracts/lsp-types.js";

function diagnostic(message: string, line: number): Diagnostic {
  return {
    filePath: "/tmp/project/src/a.ts",
    line,
    column: 1,
    message,
    severity: "error"
  };
}

describe("DiagnosticsLedger", () => {
  it("replaces diagnostics for the same file on publish", () => {
    const ledger = new DiagnosticsLedger();
    ledger.publish("file:///tmp/project/src/a.ts", [diagnostic("first", 1)]);
    ledger.publish("file:///tmp/project/src/a.ts", [diagnostic("second", 2)]);

    expect(ledger.getForFile("/tmp/project/src/a.ts")).toHaveLength(1);
    expect(ledger.getForFile("/tmp/project/src/a.ts")[0]?.message).toBe("second");
  });

  it("caps diagnostics per file and globally", () => {
    const ledger = new DiagnosticsLedger();
    const many = Array.from({ length: MAX_DIAGNOSTICS_PER_FILE + 5 }, (_, index) =>
      diagnostic(`err-${index}`, index + 1)
    );
    ledger.publish("file:///tmp/project/src/a.ts", many);
    expect(ledger.getForFile("/tmp/project/src/a.ts")).toHaveLength(MAX_DIAGNOSTICS_PER_FILE);

    for (let fileIndex = 0; fileIndex < 8; fileIndex++) {
      ledger.publish(
        `file:///tmp/project/src/file-${fileIndex}.ts`,
        Array.from({ length: MAX_DIAGNOSTICS_PER_FILE }, (_, index) =>
          diagnostic(`f${fileIndex}-${index}`, index + 1)
        )
      );
    }

    let total = 0;
    for (let fileIndex = 0; fileIndex < 8; fileIndex++) {
      total += ledger.getForFile(`/tmp/project/src/file-${fileIndex}.ts`).length;
    }
    total += ledger.getForFile("/tmp/project/src/a.ts").length;
    expect(total).toBeLessThanOrEqual(MAX_DIAGNOSTICS_GLOBAL);
  });
});

describe("DiagnosticsLedger bookkeeping", () => {
  const held = (ledger: DiagnosticsLedger) =>
    ledger as unknown as {
      byFile: Map<string, unknown>;
      waiters: Map<string, unknown>;
      publishedAt: { size: number };
    };

  it("keeps no entry for a file whose diagnostics were cleared", () => {
    const ledger = new DiagnosticsLedger();
    ledger.publish("file:///tmp/project/src/a.ts", [diagnostic("broken", 1)]);
    ledger.publish("file:///tmp/project/src/a.ts", []);
    expect(held(ledger).byFile.size).toBe(0);
    expect(ledger.getForFile("/tmp/project/src/a.ts")).toEqual([]);
  });

  it("keeps no waiter set for a file nobody waits on", () => {
    const ledger = new DiagnosticsLedger();
    const waiter = () => undefined;
    ledger.onWaiter("file:///tmp/project/src/a.ts", waiter);
    ledger.offWaiter("file:///tmp/project/src/a.ts", waiter);
    ledger.onWaiter("file:///tmp/project/src/b.ts", waiter);
    ledger.publish("file:///tmp/project/src/b.ts", []);
    expect(held(ledger).waiters.size).toBe(0);
  });

  it("remembers at most the bounded number of publishes, newest first", () => {
    const ledger = new DiagnosticsLedger();
    const before = ledger.currentSeq();
    for (let i = 0; i < MAX_TRACKED_PUBLISHES + 10; i += 1) {
      ledger.publish(`file:///tmp/project/src/gen-${i}.ts`, []);
    }
    expect(held(ledger).publishedAt.size).toBe(MAX_TRACKED_PUBLISHES);
    expect(ledger.hasPublishSince("file:///tmp/project/src/gen-0.ts", before)).toBe(false);
    expect(
      ledger.hasPublishSince(`file:///tmp/project/src/gen-${MAX_TRACKED_PUBLISHES + 9}.ts`, before)
    ).toBe(true);
  });
});
