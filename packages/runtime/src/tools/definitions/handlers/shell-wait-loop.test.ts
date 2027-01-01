import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { handleShellTool } from "./shell-tool-handlers.js";
import { getShellManager, killAllShellTasksForWorkspace } from "../../shell/shell-task-registry.js";
import { killInspectorShellTask } from "../../../ipc/inspector-shell-tasks.js";
import { runWithToolProgress } from "../../../display-catalog/tool-progress.js";

const roots: string[] = [];

function freshRoot(): string {
  const root = makeTempDirSync("mokun-shell-wait-loop-");
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

async function startAndWait(
  root: string,
  command: string,
  timeoutMs?: number
): Promise<Record<string, unknown>> {
  const started = JSON.parse(
    (await handleShellTool("shell_start", root, {
      command,
      ...(timeoutMs ? { timeout_ms: timeoutMs } : {})
    })) ?? "{}"
  ) as { success?: boolean; task_id?: string };
  expect(started.success).toBe(true);
  const waited = await handleShellTool("shell_task", root, {
    action: "wait",
    task_id: started.task_id,
    timeout_ms: 15_000
  });
  return JSON.parse(waited ?? "{}") as Record<string, unknown>;
}

describe("a readiness loop runs as a background task", () => {
  const loop = (okAt: number): string =>
    `i=0; while [ $i -lt 20 ]; do i=$((i+1)); [ $i -ge ${okAt} ] && exit 0; sleep 0.1; done; exit 1`;

  it("shell_exec runs the loop too, and shell_start runs it to a clean exit", async () => {
    const root = freshRoot();
    const ran = await handleShellTool("shell_exec", root, { command: loop(3) });
    expect(ran).not.toContain("[BLOCKED");

    const result = await startAndWait(root, loop(3));
    expect(result.status).toBe("completed");
    expect(result.exit_code).toBe(0);
  });

  it("reports a loop whose condition never holds as a failed task", async () => {
    const result = await startAndWait(freshRoot(), loop(99));
    expect(result.status).toBe("failed");
    expect(result.exit_code).toBe(1);
  });

  it("kills a loop at its timeout_ms bound", async () => {
    const result = await startAndWait(freshRoot(), "while true; do sleep 1; done", 5_000);
    expect(result.status).toBe("killed");
  }, 20_000);
});

describe("shell_exec foreground wait", () => {
  it("keeps a command bounded by timeout_ms in the foreground past the learned wait", async () => {
    const root = freshRoot();
    // A quick settled run teaches the workspace a wait at the floor (5 s).
    expect(await handleShellTool("shell_exec", root, { command: "echo warm" })).toContain("warm");
    const unbounded = JSON.parse(
      (await handleShellTool("shell_exec", root, { command: "sleep 5.5; echo late" })) ?? "{}"
    ) as { backgrounded?: boolean };
    expect(unbounded.backgrounded).toBe(true);
    const bounded = await handleShellTool("shell_exec", root, {
      command: "sleep 5.5; echo bounded",
      timeout_ms: 60_000
    });
    expect(bounded).toContain("bounded");
    expect(bounded).not.toContain('"backgrounded":true');
  }, 30_000);

  it("hands a command waiting at a prompt back instead of waiting out its timeout", async () => {
    const root = freshRoot();
    const started = Date.now();
    const raw = await handleShellTool("shell_exec", root, {
      command: "printf 'Overwrite existing file? (y/n) '; sleep 60",
      timeout_ms: 90_000
    });
    expect(Date.now() - started).toBeLessThan(15_000);
    const result = JSON.parse(raw ?? "{}") as { backgrounded?: boolean; needs_input?: boolean };
    expect(result.backgrounded).toBe(true);
    expect(result.needs_input).toBe(true);
  }, 30_000);
});

describe("a command the user stops while the answer waits on it", () => {
  /** Runs `call` and stops the command as a client does, once the running row offers it. */
  function stoppedByUser(
    root: string,
    call: () => Promise<string | undefined>
  ): Promise<string | undefined> {
    return runWithToolProgress(({ shellTaskId }) => {
      if (shellTaskId) expect(killInspectorShellTask(root, shellTaskId).success).toBe(true);
    }, call);
  }
  const hanging = "echo 12 tests passed; sleep 30";

  it("answers shell_exec at once with what it printed, as called off by the user", async () => {
    const root = freshRoot();
    const started = Date.now();
    const answer = await stoppedByUser(
      root,
      async () => (await handleShellTool("shell_exec", root, { command: hanging })) ?? undefined
    );
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(JSON.parse(answer ?? "{}")).toMatchObject({
      success: false,
      cancelled: true,
      stopped_by_user: true,
      output_tail: "12 tests passed"
    });
    expect(getShellManager(root).list(5)[0]?.status).toBe("killed");
  });

  it("answers a wait on a background command the same way", async () => {
    const root = freshRoot();
    const { task_id } = JSON.parse(
      (await handleShellTool("shell_start", root, { command: hanging })) ?? "{}"
    ) as { task_id: string };
    const answer = await stoppedByUser(
      root,
      async () =>
        (await handleShellTool("shell_task", root, { action: "wait", task_id })) ?? undefined
    );
    expect(JSON.parse(answer ?? "{}")).toMatchObject({ cancelled: true, stopped_by_user: true });
  });
});
