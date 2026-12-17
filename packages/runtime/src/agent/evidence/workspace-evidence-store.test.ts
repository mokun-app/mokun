import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { EvidenceLedger } from "./evidence-ledger.js";
import { WorkspaceEvidenceStore } from "./workspace-evidence-store.js";

function pass(ledger: EvidenceLedger, checkId: string): void {
  ledger.append({
    checkId,
    checkVersion: "1",
    subject: ["src/app.ts"],
    outcome: "pass",
    summary: `${checkId} ok`,
    identity: { epoch: "e1", subjectHashes: { "src/app.ts": "h1" }, checkArgsHash: "a" }
  });
}

describe("WorkspaceEvidenceStore", () => {
  it("concurrent flushes from two chats keep both chats' records", async () => {
    const root = await makeTempDir("mokun-evidence-store-");
    const chatA = new EvidenceLedger();
    const chatB = new EvidenceLedger();
    // Both submits loaded the (empty) store before either flushed.
    await new WorkspaceEvidenceStore(root).loadInto(chatA);
    await new WorkspaceEvidenceStore(root).loadInto(chatB);
    pass(chatA, "typecheck");
    pass(chatB, "unit_tests");

    await Promise.all([
      new WorkspaceEvidenceStore(root).save(chatA),
      new WorkspaceEvidenceStore(root).save(chatB)
    ]);

    const reloaded = new EvidenceLedger();
    await new WorkspaceEvidenceStore(root).loadInto(reloaded);
    expect(
      reloaded
        .all()
        .map((record) => record.checkId)
        .sort()
    ).toEqual(["typecheck", "unit_tests"]);
  });

  it("re-saving a ledger does not duplicate its records", async () => {
    const root = await makeTempDir("mokun-evidence-store-");
    const ledger = new EvidenceLedger();
    pass(ledger, "typecheck");
    const store = new WorkspaceEvidenceStore(root);
    await store.save(ledger);
    await store.save(ledger);

    const reloaded = new EvidenceLedger();
    await store.loadInto(reloaded);
    expect(reloaded.all()).toHaveLength(1);
  });

  it("drops the call of a record loaded from an earlier run", async () => {
    const root = await makeTempDir("mokun-evidence-store-");
    const earlier = new EvidenceLedger();
    earlier.append({
      checkId: "workspace_browser_verify",
      checkVersion: "1",
      subject: ["a.html"],
      outcome: "fail",
      summary: "red",
      identity: { epoch: "workspace", subjectHashes: { "a.html": "h" }, checkArgsHash: "a" },
      call: { argsHash: "x", target: "a.html", writeEpoch: 0 }
    });
    const store = new WorkspaceEvidenceStore(root);
    await store.save(earlier);

    const next = new EvidenceLedger();
    await store.loadInto(next);
    expect(next.all()).toHaveLength(1);
    expect(next.all()[0]?.call).toBeUndefined();
  });
});
