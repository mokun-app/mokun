import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CodeRepairSession } from "./code-repair-session.js";
import { makeTempDir } from "@mokun/core/test-support";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-repair-");
}

async function writeFixture(root: string, filePath: string, content: string): Promise<void> {
  const abs = path.join(root, filePath);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content, "utf8");
}

describe("CodeRepairSession", () => {
  it("rolls back when diagnostics worsen on an existing file", async () => {
    const root = await tmpRoot();
    const filePath = "src/app.ts";
    const good = "export const value = 1;\n";
    const bad = "export const value = 1;\nfunction oops( {\n  return value;\n}\n";
    await writeFixture(root, filePath, good);

    const session = new CodeRepairSession();
    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: good,
      postWriteContent: bad
    });

    expect(result.rolledBack).toBe(true);
    expect(result.postDiagnostics.errorCount).toBe(0);
    expect(result.suffix).toContain("[REPAIR ROLLBACK]");
    expect(result.suffix).toContain("The rejected edit failed with:");
    expect(result.suffix).not.toContain("Read the file");
    await expect(readFile(path.join(root, filePath), "utf8")).resolves.toBe(good);
  });

  it("returns the rejected JavaScript diagnostics without the checker scratch path", async () => {
    const root = await tmpRoot();
    const filePath = "game.js";
    const good = "function ok() { return 1; }\n";
    const bad = `${good}function taunt( {\n  return 1;\n}\n`;
    await writeFixture(root, filePath, good);

    const session = new CodeRepairSession();
    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: good,
      postWriteContent: bad
    });

    expect(result.rolledBack).toBe(true);
    expect(result.postDiagnostics.errorCount).toBe(0);
    expect(result.suffix).toContain("SyntaxError");
    expect(result.suffix).toContain("game.js:");
    expect(result.suffix).not.toContain(".mokun/tmp/diag-");
    expect(result.suffix).toContain("These diagnostics are from the rejected edit.");
    await expect(readFile(path.join(root, filePath), "utf8")).resolves.toBe(good);
  });

  it("records an automatic diagnostic rollback through the checkpoint owner", async () => {
    const root = await tmpRoot();
    const filePath = "src/checkpointed.ts";
    const good = "export const value = 1;\n";
    const bad = "export const value = 1;\nfunction oops( {\n";
    await writeFixture(root, filePath, bad);
    const before: string[] = [];
    const after: string[] = [];
    const session = new CodeRepairSession({
      recordBeforeWrite: (path) => before.push(path),
      recordAfterWrite: (path) => after.push(path)
    });

    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: good,
      postWriteContent: bad
    });

    expect(result.rolledBack).toBe(true);
    expect(before).toEqual([filePath]);
    expect(after).toEqual([filePath]);
  });

  it("requires RecoveryEngine authorization before an automatic rollback", async () => {
    const root = await tmpRoot();
    const filePath = "src/blocked.ts";
    const good = "export const value = 1;\n";
    const bad = "export const value = 1;\nfunction oops( {\n";
    await writeFixture(root, filePath, bad);
    const session = new CodeRepairSession();
    session.setRecoveryAuthorizer(() => false);
    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: good,
      postWriteContent: bad
    });
    expect(result.rolledBack).toBe(false);
    expect(result.suffix).toContain("ROLLBACK OFF");
    await expect(readFile(path.join(root, filePath), "utf8")).resolves.toBe(bad);
  });

  it("limits unbound automatic rollbacks per subject and resets the fallback budget", async () => {
    const root = await tmpRoot();
    const filePath = "src/bounded.ts";
    const good = "export const value = 1;\n";
    const bad = "export const value = 1;\nfunction oops( {\n";
    await writeFixture(root, filePath, bad);
    const session = new CodeRepairSession();
    const input = {
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: good,
      postWriteContent: bad
    };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await writeFixture(root, filePath, bad);
      expect((await session.evaluateAfterWrite(input)).rolledBack).toBe(true);
    }
    await writeFixture(root, filePath, bad);
    const exhausted = await session.evaluateAfterWrite(input);
    expect(exhausted.rolledBack).toBe(false);
    expect(exhausted.suffix).toContain("ROLLBACK OFF");
    expect(exhausted.suffix).not.toContain("Stop editing");

    session.reset();
    await writeFixture(root, filePath, bad);
    expect((await session.evaluateAfterWrite(input)).rolledBack).toBe(true);
  });

  it("reports a failed single-file restore instead of throwing", async () => {
    const root = await tmpRoot();
    const filePath = "src/not-a-file.ts";
    await mkdir(path.join(root, filePath), { recursive: true });
    const session = new CodeRepairSession();
    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: "export const value = 1;\n",
      postWriteContent: "function oops( {\n"
    });

    expect(result.rolledBack).toBe(false);
    expect(result.suffix).toContain("[REPAIR ROLLBACK FAILED]");
    // Without the revert tool on the surface the undo is the user's.
    expect(result.suffix).toContain("only the user can do that");
    expect(result.suffix).not.toContain("workspace_revert");

    const offered = new CodeRepairSession();
    offered.setToolOffer((name) => name === "workspace_revert");
    const withRevert = await offered.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: "export const value = 1;\n",
      postWriteContent: "function oops( {\n"
    });
    expect(withRevert.suffix).toContain("`workspace_revert` with scope=last_transaction");
    expect(withRevert.suffix).not.toContain("only the user");
  });

  it("does not roll back new files that start with errors", async () => {
    const root = await tmpRoot();
    const filePath = "src/new.ts";
    const bad = "function oops( {\n  return 1;\n}\n";
    await writeFixture(root, filePath, bad);

    const session = new CodeRepairSession();
    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: null,
      postWriteContent: bad
    });

    expect(result.rolledBack).toBe(false);
    expect(result.suffix).toContain("[DIAGNOSTICS]");
    await expect(readFile(path.join(root, filePath), "utf8")).resolves.toBe(bad);
  });

  it("accepts edits that fix errors without rollback", async () => {
    const root = await tmpRoot();
    const filePath = "src/fix.ts";
    const broken = "export const x = 1;\nfunction oops( {\n  return x;\n}\n";
    const fixed =
      "export const x = 1;\nexport function add(a: number, b: number) { return a + b; }\n";
    await writeFixture(root, filePath, broken);

    const session = new CodeRepairSession();
    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: broken,
      postWriteContent: fixed
    });

    expect(result.rolledBack).toBe(false);
    expect(result.postDiagnostics.errorCount).toBe(0);
  });

  it("warns on repair stall after repeated identical fingerprints", async () => {
    const root = await tmpRoot();
    const filePath = "src/stall.ts";
    const broken = "function oops( {\n  return 1;\n}\n";
    await writeFixture(root, filePath, broken);

    const session = new CodeRepairSession();
    const input = {
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: broken,
      postWriteContent: broken
    };

    const first = await session.evaluateAfterWrite(input);
    expect(first.suffix).not.toContain("[REPAIR STALL]");

    const second = await session.evaluateAfterWrite(input);
    expect(second.suffix).toContain("[REPAIR STALL]");
  });

  it("resets stall tracking when a file becomes clean", async () => {
    const root = await tmpRoot();
    const filePath = "src/clean.ts";
    const broken = "function oops( {\n  return 1;\n}\n";
    const fixed = "export const ok = true;\n";
    await writeFixture(root, filePath, broken);

    const session = new CodeRepairSession();
    await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: broken,
      postWriteContent: broken
    });
    await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: broken,
      postWriteContent: broken
    });

    await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: broken,
      postWriteContent: fixed
    });

    await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: fixed,
      postWriteContent: broken
    });
    const afterClean = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: fixed,
      postWriteContent: broken
    });
    expect(afterClean.suffix).not.toContain("[REPAIR STALL]");
  });

  it("names the new errors and the rejected edit, and labels a repeat", async () => {
    const root = await tmpRoot();
    const filePath = "src/repeat.ts";
    const good = "export const value = 1;\n";
    const bad = "export const value = 1;\nfunction oops( {\n";
    const session = new CodeRepairSession();
    const input = {
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: good,
      postWriteContent: bad
    };

    await writeFixture(root, filePath, bad);
    const first = await session.evaluateAfterWrite(input);
    expect(first.rolledBack).toBe(true);
    expect(first.suffix).toContain("The rejected edit failed with:");
    expect(first.suffix).toContain("Rejected edit (lines as you wrote them, now undone):");
    expect(first.suffix).toContain("2| function oops( {");
    expect(first.suffix).not.toContain("SAME error");

    await writeFixture(root, filePath, bad);
    const second = await session.evaluateAfterWrite(input);
    expect(second.rolledBack).toBe(true);
    expect(second.suffix).toContain("SAME error as an earlier rollback");
  });

  it("does not roll back when the serving class disarms it (capable models fix forward)", async () => {
    const root = await tmpRoot();
    const filePath = "src/capable.ts";
    const good = "export const value = 1;\n";
    const bad = "export const value = 1;\nfunction oops( {\n";
    await writeFixture(root, filePath, bad);
    const session = new CodeRepairSession();
    session.setDiagnosticRollbackArmed(() => false);
    const result = await session.evaluateAfterWrite({
      workspaceRoot: root,
      relativePath: filePath,
      preWriteContent: good,
      postWriteContent: bad
    });
    expect(result.rolledBack).toBe(false);
    expect(result.suffix).not.toContain("ROLLBACK");
    expect(result.suffix).toContain("[DIAGNOSTICS]");
    await expect(readFile(path.join(root, filePath), "utf8")).resolves.toBe(bad);
  });
});
