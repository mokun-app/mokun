import { afterEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import { handleShellTool } from "../shell-tool-handlers.js";
import {
  appendBoundedShellOutput,
  SHELL_OUTPUT_HEAD_CHARS
} from "../../../shell/shell-output-window.js";
import { getShellManager } from "../../../shell/shell-task-registry.js";

describe("shell_task read pages by absolute offset", () => {
  let workspaceRoot = "";

  afterEach(() => {
    if (workspaceRoot) {
      getShellManager(workspaceRoot).killAll();
      rmSync(workspaceRoot, { recursive: true, force: true });
      workspaceRoot = "";
    }
  });

  async function read(taskId: string, offset: number, maxChars = 16_000) {
    const raw = await handleShellTool("shell_task", workspaceRoot, {
      action: "read",
      task_id: taskId,
      offset,
      max_chars: maxChars
    });
    return JSON.parse(raw as string) as {
      output: string;
      next_offset: number;
      total_chars: number;
      has_more: boolean;
      omitted_range?: { from: number; to: number };
      tail_starts_at?: number;
    };
  }

  it("crosses the dropped middle once and keeps has_more while running", async () => {
    workspaceRoot = makeTempDirSync("mokun-shell-offsets-");
    const task = getShellManager(workspaceRoot).start("sleep 30", 60_000);
    appendBoundedShellOutput(task, "y".repeat(400_000));
    const nearHeadEnd = await read(task.id, SHELL_OUTPUT_HEAD_CHARS - 10);
    expect(nearHeadEnd.omitted_range?.from).toBe(SHELL_OUTPUT_HEAD_CHARS);
    expect(nearHeadEnd.tail_starts_at).toBe(nearHeadEnd.omitted_range?.to);
    expect(nearHeadEnd.output).toContain("output continues at offset");
    expect(nearHeadEnd.has_more).toBe(true);

    const atEnd = await read(task.id, nearHeadEnd.total_chars);
    expect(atEnd.output).toBe("");
    expect(atEnd.has_more).toBe(true); // still running: more may come
    appendBoundedShellOutput(task, "fresh");
    const fresh = await read(task.id, atEnd.next_offset);
    expect(fresh.output).toBe("fresh");
    expect(fresh.next_offset).toBe(400_005);
  });
});
