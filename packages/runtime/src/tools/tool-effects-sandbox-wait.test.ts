import { describe, expect, it, vi } from "vitest";

import { awaitSandboxForToolCall } from "./tool-effects-read-only.js";

/** A sandbox session that has not finished starting. */
const pending = () => new Promise<void>(() => {});

describe("awaitSandboxForToolCall", () => {
  it("lets a read settle while the sandbox is still starting", async () => {
    const prepare = vi.fn(pending);
    await awaitSandboxForToolCall("workspace_read", prepare);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("holds a call that may start a process until the sandbox answered", async () => {
    let ready = () => {};
    let ran = false;
    const call = awaitSandboxForToolCall(
      "shell_exec",
      () => new Promise<void>((resolve) => (ready = resolve))
    ).then(() => (ran = true));
    await Promise.resolve();
    expect(ran).toBe(false);
    ready();
    await call;
    expect(ran).toBe(true);
  });
});
