import { describe, expect, it } from "vitest";

import {
  createWriteChurnLedger,
  editHashes,
  formatChurnEvidence,
  callRunsProjectCode,
  isNoopWriteResult,
  recordWriteForChurn
} from "./write-churn-policy.js";

describe("editHashes", () => {
  it("is undefined for writes that carry no directed edit", () => {
    expect(editHashes({ path: "a.ts" })).toBeUndefined();
    expect(editHashes({ path: "a.ts", oldString: "x" })).toBeUndefined();
    expect(editHashes({ path: "a.ts", oldString: "x", newString: "x" })).toBeUndefined();
  });

  it("pairs a forward edit with its exact inverse", () => {
    const forwardEdit = editHashes({ path: "a.ts", oldString: "a", newString: "b" })!;
    const backwardEdit = editHashes({ path: "a.ts", oldString: "b", newString: "a" })!;
    expect(forwardEdit.forward).toBe(backwardEdit.inverse);
    expect(forwardEdit.inverse).toBe(backwardEdit.forward);
  });

  it("treats an indentation-only difference as a real change, not a round trip", () => {
    const forwardEdit = editHashes({ path: "a.ts", oldString: "a", newString: "  b" })!;
    const notInverse = editHashes({ path: "a.ts", oldString: "b", newString: "a" })!;
    expect(notInverse.forward).not.toBe(forwardEdit.inverse);
  });
});

describe("recordWriteForChurn", () => {
  it("flags the edit that undoes an earlier one on the same path", () => {
    const ledger = createWriteChurnLedger();
    expect(
      recordWriteForChurn(ledger, {
        path: "src/styles/globals.css",
        oldString: "@theme {",
        newString: '@source "../**/*.tsx";\n\n@theme {'
      }).kind
    ).toBe("none");

    const verdict = recordWriteForChurn(ledger, {
      path: "src/styles/globals.css",
      oldString: '@source "../**/*.tsx";\n\n@theme {',
      newString: "@theme {"
    });
    expect(verdict).toMatchObject({ kind: "revert", path: "src/styles/globals.css" });
  });

  it("does not treat the same edit on a different path as a revert", () => {
    const ledger = createWriteChurnLedger();
    recordWriteForChurn(ledger, { path: "a.ts", oldString: "a", newString: "b" });
    const verdict = recordWriteForChurn(ledger, { path: "b.ts", oldString: "b", newString: "a" });
    expect(verdict.kind).toBe("none");
  });

  it("accumulates reverted paths across the run", () => {
    const ledger = createWriteChurnLedger();
    recordWriteForChurn(ledger, { path: "a.ts", oldString: "a", newString: "b" });
    recordWriteForChurn(ledger, { path: "a.ts", oldString: "b", newString: "a" });
    recordWriteForChurn(ledger, { path: "b.ts", oldString: "x", newString: "y" });
    const verdict = recordWriteForChurn(ledger, { path: "b.ts", oldString: "y", newString: "x" });
    expect(verdict).toMatchObject({ kind: "revert", revertedPaths: ["a.ts", "b.ts"] });
  });

  it("never treats forward progress as churn, however many writes land (night eval 2026-10-03)", () => {
    const ledger = createWriteChurnLedger();
    expect(recordWriteForChurn(ledger, { path: "showdown/index.html" }).kind).toBe("none");
    for (let i = 0; i < 40; i++) {
      const verdict = recordWriteForChurn(ledger, {
        path: "showdown/index.html",
        oldString: `scene ${i}`,
        newString: `scene ${i + 1}`
      });
      expect(verdict.kind).toBe("none");
    }
  });
});

describe("isNoopWriteResult", () => {
  it("is true only when both additions and deletions are present and zero", () => {
    expect(isNoopWriteResult(JSON.stringify({ success: true, additions: 0, deletions: 0 }))).toBe(
      true
    );
    expect(isNoopWriteResult(JSON.stringify({ success: true, additions: 1, deletions: 0 }))).toBe(
      false
    );
    expect(isNoopWriteResult('{"success":true}')).toBe(false);
    expect(isNoopWriteResult("Error: old_string not found")).toBe(false);
  });

  it("accepts any tool's `unchanged: true` write result — the shared contract, no tool names", () => {
    const deliverable = {
      success: true,
      path: "artifacts/documents/q3.xlsx",
      writtenPaths: ["artifacts/documents/q3.xlsx"],
      status: "ok"
    };
    expect(isNoopWriteResult(JSON.stringify({ ...deliverable, unchanged: true }))).toBe(true);
    expect(isNoopWriteResult(JSON.stringify({ ...deliverable, unchanged: false }))).toBe(false);
    expect(isNoopWriteResult(JSON.stringify(deliverable))).toBe(false);
    // Prose that merely mentions the word is not the contract.
    expect(isNoopWriteResult('OK: "unchanged": true was not set')).toBe(false);
  });
});

describe("formatChurnEvidence", () => {
  it("names the path and any siblings already reverted", () => {
    expect(
      formatChurnEvidence({
        kind: "revert",
        path: "next.config.ts",
        revertedPaths: ["globals.css", "next.config.ts"]
      })
    ).toBe(
      "`next.config.ts` was edited back to a state it already had (also reverted this run: globals.css)."
    );
  });

  it("is empty when there is nothing to report", () => {
    expect(formatChurnEvidence({ kind: "none" })).toBe("");
  });
});

describe("observation between edits", () => {
  it("treats a restore after a project run as a restore, not a revert", () => {
    const ledger = createWriteChurnLedger();
    recordWriteForChurn(ledger, { path: "a.rs", oldString: "ok", newString: "broken" });
    ledger.observations += 1;
    expect(
      recordWriteForChurn(ledger, { path: "a.rs", oldString: "broken", newString: "ok" }).kind
    ).toBe("none");
  });

  it("flags a second break right after the restore with nothing run in between", () => {
    const ledger = createWriteChurnLedger();
    recordWriteForChurn(ledger, { path: "a.rs", oldString: "ok", newString: "broken" });
    ledger.observations += 1;
    recordWriteForChurn(ledger, { path: "a.rs", oldString: "broken", newString: "ok" });
    expect(
      recordWriteForChurn(ledger, { path: "a.rs", oldString: "ok", newString: "broken" }).kind
    ).toBe("revert");
  });
});

describe("callRunsProjectCode", () => {
  it("is true for shell and verify calls, false for reads and edits", () => {
    expect(callRunsProjectCode("shell_exec", '{"command":"cargo test"}')).toBe(true);
    expect(callRunsProjectCode("workspace_verify_project", "{}")).toBe(true);
    expect(callRunsProjectCode("workspace_read", '{"path":"a"}')).toBe(false);
    expect(callRunsProjectCode("workspace_replace", "{}")).toBe(false);
  });
});
