import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "../../../checkpoints/checkpoint-manager.js";
import { MAX_SNAPSHOT_BYTES } from "../../../checkpoints/checkpoint-preimage.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { executeBuiltinTool, type BuiltinToolExecutorDeps } from "./builtin-tool-executor.js";
import { ToolWriteSession } from "./tool-write-plane.js";
import { getWriteTools } from "../../workspace/workspace-tools.js";
import { runWithToolWorkspace } from "../../tool-workspace-scope.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tmpRoot(prefix = "mokun-plane-targets-"): string {
  const root = makeTempDirSync(prefix);
  roots.push(root);
  return root;
}

function deps(
  root: string,
  overrides: Partial<BuiltinToolExecutorDeps> = {}
): BuiltinToolExecutorDeps {
  return {
    workspaceRoot: root,
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    },
    ...overrides
  };
}

async function run(d: BuiltinToolExecutorDeps, name: string, args: unknown): Promise<string> {
  const call = {
    id: "call-1",
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  } as ProviderToolCall;
  try {
    return await executeBuiltinTool(d, call);
  } catch (error) {
    return `THROW ${(error as Error).message}`;
  }
}

describe("checkpoint subject = the physical target the handler writes", () => {
  for (const placement of ["inside", "outside"] as const) {
    it(`working folder ${placement} the workspace: delete + edit rewind in the folder`, async () => {
      const root = tmpRoot();
      const folder = placement === "inside" ? path.join(root, "folder") : tmpRoot("mokun-wf-");
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, "notes.md"), "PRECIOUS");
      writeFileSync(path.join(folder, "edit.md"), "E0");
      // Same relative names at the workspace root must never be touched.
      writeFileSync(path.join(root, "notes.md"), "ROOT NOTES");
      const manager = new CheckpointManager(root);
      manager.beginRun("working folder");
      const d = deps(root, {
        checkpointManager: manager,
        workingFolder: folder,
        chatDeliverableScope: { sessionId: "sess1" }
      });

      const del = JSON.parse(await run(d, "workspace_delete", { path: "notes.md" }));
      expect(del.success).toBe(true);
      expect(del.note).toMatch(/checkpointed — Restore checkpoint/);
      await run(d, "workspace_replace", { path: "edit.md", old_string: "E0", new_string: "E1" });
      await run(d, "workspace_create", { path: "fresh.md", content: "NEW" });
      expect(readFileSync(path.join(folder, "edit.md"), "utf8")).toBe("E1");

      const result = manager.rewindLast();
      expect(result?.errors).toEqual([]);
      expect(readFileSync(path.join(folder, "notes.md"), "utf8")).toBe("PRECIOUS");
      expect(readFileSync(path.join(folder, "edit.md"), "utf8")).toBe("E0");
      expect(existsSync(path.join(folder, "fresh.md"))).toBe(false);
      expect(readFileSync(path.join(root, "notes.md"), "utf8")).toBe("ROOT NOTES");
    });
  }

  it("records nothing for a target the sandbox rejects (symlinked folder leaving the workspace)", async () => {
    const root = tmpRoot();
    const outside = tmpRoot("mokun-outside-");
    writeFileSync(path.join(outside, "x.ts"), "ORIGINAL");
    symlinkSync(outside, path.join(root, "shared"));
    const manager = new CheckpointManager(root);
    manager.beginRun("escape");
    const d = deps(root, { checkpointManager: manager });
    expect(await run(d, "workspace_create", { path: "shared/x.ts", content: "AGENT" })).toMatch(
      /escapes workspace sandbox/
    );
    expect(await run(d, "workspace_create", { path: "shared/new.ts", content: "AGENT" })).toMatch(
      /escapes workspace sandbox/
    );
    expect(manager.listRuns()).toEqual([]);
    writeFileSync(path.join(outside, "x.ts"), "USER EDIT LATER");
    writeFileSync(path.join(outside, "new.ts"), "USER FILE");
    expect(manager.rewindLast()).toBeNull();
    expect(readFileSync(path.join(outside, "x.ts"), "utf8")).toBe("USER EDIT LATER");
    expect(existsSync(path.join(outside, "new.ts"))).toBe(true);
  });

  it("prunes the entries of a call the handler rejected (no Files Changed row, no false restore)", async () => {
    const root = tmpRoot();
    writeFileSync(path.join(root, "a.ts"), "export const a = 1;\n");
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("rejected");
    const d = deps(root, { checkpointManager: manager });
    // The handler rejects (thrown or as a failure result) before writing.
    const out = await run(d, "workspace_replace", {
      path: "a.ts",
      old_string: "NOT THERE",
      new_string: "x"
    });
    expect(out).toMatch(/THROW|"success":false/);
    expect(manager.listRunFiles(runId)).toEqual([]);
    const failed = await run(d, "workspace_append", { path: "../outside.ts", content: "x" });
    expect(failed).toMatch(/sandbox/);
    expect(manager.listRunFiles(runId)).toEqual([]);
  });

  it("refuses destructive ops on harness-owned and root targets under any spelling", async () => {
    const root = tmpRoot();
    mkdirSync(path.join(root, ".mokun", "checkpoints"), { recursive: true });
    writeFileSync(path.join(root, "keep.ts"), "K");
    const manager = new CheckpointManager(root);
    manager.beginRun("prior");
    manager.recordBeforeWrite("keep.ts");
    manager.beginRun("wipe");
    const d = deps(root, { checkpointManager: manager });
    for (const target of [".", ".mokun", "src/../.mokun", ".MOKUN", ".mokun/CHECKPOINTS"]) {
      const out = JSON.parse(await run(d, "workspace_delete", { path: target, recursive: true }));
      expect(out.success, target).toBe(false);
    }
    expect(existsSync(path.join(root, ".mokun", "checkpoints"))).toBe(true);
    expect(manager.listRuns().map((r) => r.label)).toContain("prior");
    const move = JSON.parse(
      await run(d, "workspace_move", { from: "keep.ts", to: ".mokun/checkpoints/x" })
    );
    expect(move.success).toBe(false);
  });

  it("a deliverable writer honors the plane's refusal instead of writing anyway", async () => {
    const root = tmpRoot();
    const manager = new CheckpointManager(root);
    manager.beginRun("deliverable");
    const session = await ToolWriteSession.begin(
      { workspaceRoot: root, checkpointManager: manager },
      "create_document",
      {}
    );
    if (!("session" in session) || !session.session) throw new Error("no session");
    const sink = session.session.handlerContext().deliverableSink;
    const huge = path.join(root, "report.docx");
    writeFileSync(huge, "");
    truncateSync(huge, MAX_SNAPSHOT_BYTES + 1);
    expect(() => sink.recordBeforeWrite("report.docx")).toThrow(/cannot be checkpointed/);
    expect(() => sink.recordBeforeWrite("fresh.docx")).not.toThrow();
  });

  it("reports a partially successful delete structurally and keeps it model-revertable", async () => {
    const root = tmpRoot();
    writeFileSync(path.join(root, "a.ts"), "A");
    mkdirSync(path.join(root, "full"));
    writeFileSync(path.join(root, "full", "x.ts"), "X");
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("partial");
    const d = deps(root, { checkpointManager: manager });
    const out = JSON.parse(await run(d, "workspace_delete", { paths: ["a.ts", "full"] }));
    expect(out.success).toBe(false);
    expect(out.partial).toBe(true);
    expect(out.deleted).toEqual(["a.ts"]);
    const revert = manager.revertCurrentTransaction({
      runId,
      lastTransaction: true,
      cause: "undo"
    });
    expect(revert.success).toBe(true);
    expect(readFileSync(path.join(root, "a.ts"), "utf8")).toBe("A");
  });
});

describe("handler-owned writes are the session's own edits", () => {
  it("lets a text edit follow a patch_artifact without a re-read", async () => {
    const root = tmpRoot();
    const d = deps(root, { sessionId: "chat-1" });
    const page = "artifacts/gk/gk.html";
    const html = "<!doctype html><html><body><h1>Gießkanne</h1><p>Erinnerungen</p></body></html>";
    expect(JSON.parse(await run(d, "create_artifact", { path: page, content: html })).success).toBe(
      true
    );
    await run(d, "workspace_read", { path: page });
    // The file watcher saw the next write's change before the handler returned.
    getWriteTools(root, [], "chat-1").tracker?.markExternalModification(path.join(root, page));
    const patched = JSON.parse(
      await run(d, "patch_artifact", {
        path: page,
        replacements: [{ old_string: "<h1>Gießkanne</h1>", new_string: "<h1>Gießkanne!</h1>" }]
      })
    );
    expect(patched.success).toBe(true);
    const replaced = await run(d, "workspace_replace", {
      path: page,
      old_string: "<p>Erinnerungen</p>",
      new_string: "<p>Erinnerungszeiten</p>"
    });
    expect(replaced).not.toMatch(/modified outside the agent/);
    expect(readFileSync(path.join(root, page), "utf8")).toContain("Erinnerungszeiten");
  });
});

describe("tool workspace scope (sub-agent worktree)", () => {
  it("resolves every write against the scoped root and leaves the parent's checkpoints alone", async () => {
    const parent = tmpRoot();
    const worktree = tmpRoot("mokun-plane-worktree-");
    const checkpoints = new CheckpointManager(parent);
    checkpoints.beginRun("parent run");
    const d = deps(parent, { checkpointManager: checkpoints });

    const out = await runWithToolWorkspace({ root: worktree }, () =>
      run(d, "workspace_create", { path: "notes.md", content: "from the sub-agent\n" })
    );

    expect(out).not.toMatch(/THROW|error/i);
    expect(readFileSync(path.join(worktree, "notes.md"), "utf8")).toBe("from the sub-agent\n");
    expect(existsSync(path.join(parent, "notes.md"))).toBe(false);
  });

  it("still checkpoints a write into a granted folder outside the worktree", async () => {
    const parent = tmpRoot();
    const worktree = tmpRoot("mokun-plane-worktree-");
    const folder = tmpRoot("mokun-wf-");
    writeFileSync(path.join(folder, "shared.md"), "BEFORE");
    const recorded: string[] = [];
    const d = deps(parent, {
      checkpointManager: {
        recordBeforeWrite: (filePath: string) => {
          recorded.push(filePath);
        }
      },
      workingFolder: folder,
      chatDeliverableScope: { sessionId: "sess1" }
    });

    await runWithToolWorkspace({ root: worktree }, async () => {
      const edit = await run(d, "workspace_replace", {
        path: "shared.md",
        old_string: "BEFORE",
        new_string: "AFTER"
      });
      expect(edit).not.toMatch(/THROW|"success":false/);
    });

    expect(readFileSync(path.join(folder, "shared.md"), "utf8")).toBe("AFTER");
    expect(recorded).toEqual([path.join(folder, "shared.md")]);
  });
});
