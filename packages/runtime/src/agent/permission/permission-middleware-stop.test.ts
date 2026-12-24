import { describe, expect, it, vi } from "vitest";

import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { runWithToolCallSignal } from "../../tools/tool-call-context.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

const toolCall = {
  id: "call-1",
  type: "function" as const,
  function: { name: "shell_exec", arguments: '{"command":"npm test"}' }
};

function harness(answer: () => Promise<boolean>) {
  const ask = vi.fn(answer);
  const run = vi.fn(async () => "ran");
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    { ask },
    { shell_exec: "medium" }
  );
  const call = middleware(run);
  if (!call) throw new Error("the middleware wrapped nothing");
  return { ask, run, call };
}

describe("permission middleware on a stopped call", () => {
  it("parks no question once the call was stopped", async () => {
    const stop = new AbortController();
    const { ask, run, call } = harness(async () => true);

    const result = await runWithToolCallSignal(stop.signal, () => {
      const pending = call(toolCall);
      stop.abort();
      return pending;
    });

    expect(ask).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(result).toBe("[permission denied: run cancelled]");
  });

  it("does not run an approved call that was stopped while the question was open", async () => {
    const stop = new AbortController();
    const { run, call } = harness(async () => {
      stop.abort();
      return true;
    });

    const result = await runWithToolCallSignal(stop.signal, () => call(toolCall));

    expect(run).not.toHaveBeenCalled();
    expect(result).toBe("[permission denied: run cancelled]");
  });
});
