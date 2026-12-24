import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { CheckpointManager } from "../../../checkpoints/checkpoint-manager.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { extractUiDiff } from "../../workspace-write/diff-preview.js";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { executeBuiltinTool, type BuiltinToolExecutorDeps } from "../builtin-tool-executor.js";

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "notebook",
  "fixtures",
  "sales.ipynb"
);

function setup(): { root: string; deps: BuiltinToolExecutorDeps; manager: CheckpointManager } {
  const root = makeTempDirSync("mokun-notebook-");
  copyFileSync(FIXTURE, path.join(root, "sales.ipynb"));
  const manager = new CheckpointManager(root);
  return {
    root,
    manager,
    deps: {
      workspaceRoot: root,
      sessionId: `nb-${path.basename(root)}`,
      checkpointManager: manager,
      webSearch: {
        search: async () => "",
        fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
      }
    }
  };
}

let callSeq = 0;
async function run(deps: BuiltinToolExecutorDeps, name: string, args: unknown): Promise<string> {
  const call = {
    id: `call-${++callSeq}`,
    type: "function",
    function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) }
  } as ProviderToolCall;
  return extractUiDiff(await executeBuiltinTool(deps, call)).clean;
}

describe("notebook_edit through the executor write plane", () => {
  it("workspace_read shows addressable cells, then an edit is checkpointed and rewinds", async () => {
    const { root, deps, manager } = setup();
    const original = readFileSync(path.join(root, "sales.ipynb"), "utf8");
    const view = await run(deps, "workspace_read", { path: "sales.ipynb" });
    expect(view).toContain("[notebook] sales.ipynb");
    expect(view).toContain("id=c9d0e1f2");

    const runId = manager.beginRun("notebook");
    const out = JSON.parse(
      await run(deps, "notebook_edit", {
        notebook_path: "sales.ipynb",
        edits: JSON.stringify([
          { mode: "replace", cell: "c9d0e1f2", source: "df.revenue.sum()" },
          { mode: "insert", cell: 0, source: "## Notes", cell_type: "markdown" }
        ])
      })
    );
    expect(out, JSON.stringify(out)).toMatchObject({
      success: true,
      path: "sales.ipynb",
      cells: 5
    });

    const written = JSON.parse(readFileSync(path.join(root, "sales.ipynb"), "utf8"));
    expect(written.cells[3]).toMatchObject({
      id: "c9d0e1f2",
      source: ["df.revenue.sum()"],
      outputs: [],
      execution_count: null
    });
    expect(written.cells[2].outputs).toHaveLength(1);
    expect(manager.listRunFiles(runId).map((f) => f.relPath)).toContain("sales.ipynb");

    manager.rewindLast();
    expect(readFileSync(path.join(root, "sales.ipynb"), "utf8")).toBe(original);
  });

  it("refuses an unread or externally changed notebook and an invalid index without writing", async () => {
    const { root, deps } = setup();
    const file = path.join(root, "sales.ipynb");
    const unread = JSON.parse(
      await run(deps, "notebook_edit", { path: "sales.ipynb", cell: 0, source: "x" })
    );
    expect(unread).toMatchObject({
      success: false,
      error: expect.stringContaining("must be read")
    });

    await run(deps, "workspace_read", { path: "sales.ipynb" });
    const before = readFileSync(file, "utf8");
    const bad = JSON.parse(
      await run(deps, "notebook_edit", { path: "sales.ipynb", mode: "delete", cell: 7 })
    );
    expect(bad).toMatchObject({ success: false, error: expect.stringContaining("indices 0..3") });
    expect(readFileSync(file, "utf8")).toBe(before);

    writeFileSync(file, before.replace("Sales analysis", "Changed elsewhere"));
    const stale = JSON.parse(
      await run(deps, "notebook_edit", { path: "sales.ipynb", mode: "delete", cell: 0 })
    );
    expect(stale.success).toBe(false);
  });

  it("only edits .ipynb files", async () => {
    const { root, deps } = setup();
    writeFileSync(path.join(root, "a.py"), "x = 1\n");
    const out = JSON.parse(
      await run(deps, "notebook_edit", { path: "a.py", cell: 0, source: "y" })
    );
    expect(out).toMatchObject({ success: false, error: expect.stringContaining(".ipynb") });
  });
});
