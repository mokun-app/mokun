import { describe, expect, it } from "vitest";

import { renderRepairReport, type RepairReport } from "./repair-report.js";

const base: RepairReport = { path: "src/a.ts", revertOffered: true };

describe("renderRepairReport", () => {
  it("renders nothing for an empty report", () => {
    expect(renderRepairReport(base)).toBe("");
  });

  it("renders errors with the delta in one voice", () => {
    const text = renderRepairReport({
      ...base,
      errors: "error TS1: x",
      delta: { baseline: 1, errors: 3 }
    });
    expect(text).toBe(
      "\n\n[DIAGNOSTICS] src/a.ts has errors after this edit (errors 1 → 3; the edit is kept):\n" +
        "error TS1: x\nFix these now, unless the next edit of this change adds what they refer to."
    );
  });

  it("renders a delta alone as its own note", () => {
    expect(renderRepairReport({ ...base, delta: { baseline: 0, errors: 2 } })).toContain(
      "[DIAGNOSTICS DELTA] src/a.ts: errors 0 → 2; the edit is kept"
    );
  });

  it("renders a restored rollback with the rejected edit and repeat note", () => {
    const text = renderRepairReport({
      ...base,
      rollback: {
        state: "restored",
        baselineErrors: 0,
        rejectedErrors: 2,
        repeat: true,
        rejectedReport: "error: unexpected }",
        rejectedRegion: "12: }"
      }
    });
    expect(text).toContain("[REPAIR ROLLBACK] src/a.ts was restored");
    expect(text).toContain("(0 → 2)");
    expect(text).toContain("SAME error");
    expect(text).toContain("The rejected edit failed with:\nerror: unexpected }");
    expect(text).toContain("Rejected edit (lines as you wrote them, now undone):\n12: }");
  });

  it("renders failed and off rollbacks", () => {
    expect(
      renderRepairReport({ ...base, rollback: { state: "failed", message: "EACCES" } })
    ).toContain("automatic restore failed: EACCES. Stop editing this file. `workspace_revert`");
    expect(
      renderRepairReport({
        ...base,
        revertOffered: false,
        rollback: { state: "failed", message: "EACCES" }
      })
    ).toContain("Tell the user: Restore checkpoint");
    expect(
      renderRepairReport({ ...base, rollback: { state: "off", baselineErrors: 1, errors: 2 } })
    ).toContain("[REPAIR ROLLBACK OFF] src/a.ts increased diagnostic errors (1 → 2)");
  });

  it("renders stall with the better saved version", () => {
    const text = renderRepairReport({ ...base, stall: { attempts: 3, best: { errorCount: 1 } } });
    expect(text).toContain(
      "[REPAIR STALL] The same errors persisted after 3 attempts on src/a.ts."
    );
    expect(text).toContain(
      "[REPAIR HINT] A version of src/a.ts saved earlier in this run had fewer errors (1)"
    );
    expect(text).toContain('paths=["src/a.ts"]');
    expect(
      renderRepairReport({
        ...base,
        revertOffered: false,
        stall: { attempts: 2, best: { errorCount: 0 } }
      })
    ).not.toContain("workspace_revert");
  });
});
