import { runAgentScript, type ScriptRunResult } from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import type { SessionScope } from "../session-scope.js";
import { executeScriptRun } from "./agent-script-run.js";

vi.mock("@mokun/runtime", () => ({ runAgentScript: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

describe("a script run whose chat goes away", () => {
  it("aborts the command and records the run as cancelled", async () => {
    const listeners = new Set<() => void>();
    const ctx = {
      sessionHost: {
        onActivityChange: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        }
      }
    } as unknown as GuiRuntimeContext;
    const applyNotice = vi.fn();
    const scope = {
      sessionId: "run-1",
      store: { applyUserMessage: vi.fn(), applyNotice }
    } as unknown as SessionScope;
    vi.mocked(runAgentScript).mockImplementation(
      ({ signal }) =>
        new Promise<ScriptRunResult>((resolve) => {
          signal!.addEventListener("abort", () =>
            resolve({ exitCode: -1, stdout: "", stderr: "", failure: "cancelled" })
          );
        })
    );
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
