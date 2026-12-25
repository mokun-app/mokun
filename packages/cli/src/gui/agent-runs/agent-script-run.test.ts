import type { RunChatHost, RunChatScope, ScriptRunResult } from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import { executeScriptRun } from "./agent-script-run.js";

type ScriptHost = Pick<RunChatHost, "sessionHost" | "runSessions">;

describe("a script run whose chat goes away", () => {
  it("aborts the command and records the run as cancelled", async () => {
    const listeners = new Set<() => void>();
    const runScript = vi.fn<ScriptHost["runSessions"]["runScript"]>(
      ({ signal }) =>
        new Promise<ScriptRunResult>((resolve) => {
          signal!.addEventListener("abort", () =>
            resolve({ exitCode: -1, stdout: "", stderr: "", failure: "cancelled" })
          );
        })
    );
    const ctx = {
      sessionHost: {
        onActivityChange: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        }
      },
      runSessions: { runScript, save: vi.fn() }
    } as unknown as ScriptHost;
    const applyNotice = vi.fn();
    const scope = {
      sessionId: "run-1",
      store: { applyUserMessage: vi.fn(), applyNotice }
    } as unknown as RunChatScope & { disposed?: boolean };
    const update = vi.fn();
    const run = executeScriptRun(ctx, {
      scope,
      ledger: { update },
      command: "sleep 1000",
      instruction: "wait",
      cwd: "/work/demo"
    });

    for (const listener of listeners) listener(); // another chat's activity
    expect(update).not.toHaveBeenCalled();
    scope.disposed = true;
    for (const listener of listeners) listener();
    await run;

    expect(update).toHaveBeenCalledWith("run-1", {
      status: "cancelled",
      endedAt: expect.any(Number)
    });
    expect(applyNotice).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });
});
