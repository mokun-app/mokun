import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EvidenceLedger, hashEvidenceSubjects, hashEvidenceValue } from "./evidence-ledger.js";
import { WorkspaceEvidenceStore } from "./workspace-evidence-store.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("hashEvidenceSubjects", () => {
  it("hashes by content under a root with a trailing slash and for a directory subject", async () => {
    const root = await makeTempDir("mokun-evidence-root-");
    await mkdir(path.join(root, "src"));
    await writeFile(path.join(root, "src", "a.ts"), "one\n");
    const before = await hashEvidenceSubjects(`${root}${path.sep}`, ["src/a.ts", "src"]);
    expect(before["src/a.ts"]).not.toBe("outside-workspace");
    expect(before["src"]).not.toBe("missing");
    await writeFile(path.join(root, "src", "a.ts"), "two, longer\n");
    await writeFile(path.join(root, "src", "b.ts"), "new\n");
    const after = await hashEvidenceSubjects(`${root}${path.sep}`, ["src/a.ts", "src"]);
    expect(after["src/a.ts"]).not.toBe(before["src/a.ts"]);
    expect(after["src"]).not.toBe(before["src"]);
  });
});

describe("EvidenceLedger", () => {
  it("requires fresh passing evidence rather than merely a completed check", async () => {
    const root = await makeTempDir("mokun-evidence-");
    await writeFile(path.join(root, "app.ts"), "export const version = 1;\n");
    const ledger = new EvidenceLedger();
    const subjectHashes = await hashEvidenceSubjects(root, ["app.ts"]);
    ledger.append({
      checkId: "workspace_verify_project",
      checkVersion: "1",
      subject: ["app.ts"],
      outcome: "fail",
      summary: "typecheck failed",
      identity: { subjectHashes, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
    });

    expect(
      ledger.hasFreshPass({
        checkIds: ["workspace_verify_project"],
        subject: ["app.ts"],
        identity: { subjectHashes, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
      })
    ).toBe(false);

    ledger.append({
      checkId: "workspace_verify_project",
      checkVersion: "1",
      subject: ["app.ts"],
      outcome: "pass",
      summary: "typecheck passed",
      identity: { subjectHashes, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
    });
    expect(
      ledger.hasFreshPass({
        checkIds: ["workspace_verify_project"],
        subject: ["app.ts"],
        identity: { subjectHashes, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
      })
    ).toBe(true);
  });

  it("invalidates a pass when a checked subject changes", async () => {
    const root = await makeTempDir("mokun-evidence-");
    const file = path.join(root, "app.ts");
    await writeFile(file, "export const version = 1;\n");
    const ledger = new EvidenceLedger();
    const before = await hashEvidenceSubjects(root, ["app.ts"]);
    ledger.append({
      checkId: "workspace_verify_project",
      checkVersion: "1",
      subject: ["app.ts"],
      outcome: "pass",
      summary: "passed",
      identity: { subjectHashes: before, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
    });

    await writeFile(file, "export const version = 2;\n");
    const after = await hashEvidenceSubjects(root, ["app.ts"]);
    expect(
      ledger.hasFreshPass({
        checkIds: ["workspace_verify_project"],
        subject: ["app.ts"],
        identity: { subjectHashes: after, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
      })
    ).toBe(false);
  });

  it("cannot overwrite a future evidence ledger after a refused load", async () => {
    const root = await makeTempDir("mokun-evidence-future-");
    try {
      await mkdir(path.join(root, ".mokun"));
      const file = path.join(root, ".mokun/evidence-ledger.json");
      const original = JSON.stringify({ schemaVersion: 99, data: [{ future: true }] });
      await writeFile(file, original);
      const store = new WorkspaceEvidenceStore(root);
      const ledger = new EvidenceLedger();
      await expect(store.loadInto(ledger)).rejects.toThrow(/newer-schema/);
      await expect(store.save(ledger)).rejects.toThrow(/newer-schema/);
      expect(await readFile(file, "utf8")).toBe(original);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("refuses a ledger stored under the retired envelope and leaves it as it is", async () => {
    const root = await makeTempDir("mokun-evidence-retired-");
    try {
      await mkdir(path.join(root, ".mokun"));
      const file = path.join(root, ".mokun/evidence-ledger.json");
      const original = JSON.stringify({ schemaVersion: 1, records: [] });
      await writeFile(file, original);
      const store = new WorkspaceEvidenceStore(root);
      await expect(store.loadInto(new EvidenceLedger())).rejects.toThrow(/unsupported-legacy/);
      expect(await readFile(file, "utf8")).toBe(original);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("persists reusable evidence while retaining its identity", async () => {
    const root = await makeTempDir("mokun-evidence-");
    await writeFile(path.join(root, "app.ts"), "export const version = 1;\n");
    const subjectHashes = await hashEvidenceSubjects(root, ["app.ts"]);
    const ledger = new EvidenceLedger();
    ledger.append({
      checkId: "workspace_verify_project",
      checkVersion: "1",
      subject: ["app.ts"],
      outcome: "pass",
      summary: "passed",
      identity: { subjectHashes, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
    });
    await new WorkspaceEvidenceStore(root).save(ledger);
    const restored = new EvidenceLedger();
    await new WorkspaceEvidenceStore(root).loadInto(restored);
    expect(restored.all()).toHaveLength(1);
    expect(
      restored.hasFreshPass({
        checkIds: ["workspace_verify_project"],
        subject: ["app.ts"],
        identity: { subjectHashes, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
      })
    ).toBe(true);
  });
});

describe("evidence is incremental (E1)", () => {
  it("keeps a pass about A alive when an unrelated file B changes", async () => {
    const root = await makeTempDir("mokun-evidence-e1-");
    const a = path.join(root, "a.ts");
    const b = path.join(root, "b.ts");
    await writeFile(a, "export const a = 1;\n");
    await writeFile(b, "export const b = 1;\n");

    const ledger = new EvidenceLedger();
    const recorded = await hashEvidenceSubjects(root, ["a.ts", "b.ts"]);
    ledger.append({
      checkId: "workspace_browser_verify",
      checkVersion: "1",
      subject: ["a.ts", "b.ts"],
      outcome: "pass",
      summary: "browser verify passed",
      identity: {
        subjectHashes: recorded,
        checkArgsHash: hashEvidenceValue({}),
        epoch: "workspace"
      }
    });

    // B changes; the check was about A.
    await writeFile(b, "export const b = 2;\n");
    const afterA = await hashEvidenceSubjects(root, ["a.ts"]);

    expect(
      ledger.hasFreshPass({
        checkIds: ["workspace_browser_verify"],
        subject: ["a.ts"],
        identity: {
          subjectHashes: afterA,
          checkArgsHash: hashEvidenceValue({}),
          epoch: "workspace"
        }
      })
    ).toBe(true);
  });

  it("still invalidates when the queried file itself changes", async () => {
    const root = await makeTempDir("mokun-evidence-e1-inv-");
    const a = path.join(root, "a.ts");
    await writeFile(a, "export const a = 1;\n");
    const ledger = new EvidenceLedger();
    const before = await hashEvidenceSubjects(root, ["a.ts"]);
    ledger.append({
      checkId: "workspace_browser_verify",
      checkVersion: "1",
      subject: ["a.ts"],
      outcome: "pass",
      summary: "passed",
      identity: { subjectHashes: before, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
    });

    await writeFile(a, "export const a = 2;\n");
    const after = await hashEvidenceSubjects(root, ["a.ts"]);
    expect(
      ledger.hasFreshPass({
        checkIds: ["workspace_browser_verify"],
        subject: ["a.ts"],
        identity: { subjectHashes: after, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
      })
    ).toBe(false);
  });

  it("does not invent coverage for a path the record never checked", async () => {
    const root = await makeTempDir("mokun-evidence-e1-cov-");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
    await writeFile(path.join(root, "b.ts"), "export const b = 1;\n");
    const ledger = new EvidenceLedger();
    const onlyA = await hashEvidenceSubjects(root, ["a.ts"]);
    ledger.append({
      checkId: "workspace_verify_project",
      checkVersion: "1",
      subject: ["a.ts"],
      outcome: "pass",
      summary: "passed",
      identity: { subjectHashes: onlyA, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
    });

    const both = await hashEvidenceSubjects(root, ["a.ts", "b.ts"]);
    expect(
      ledger.hasFreshPass({
        checkIds: ["workspace_verify_project"],
        subject: ["a.ts", "b.ts"],
        identity: { subjectHashes: both, checkArgsHash: hashEvidenceValue({}), epoch: "workspace" }
      })
    ).toBe(false);
  });
});
