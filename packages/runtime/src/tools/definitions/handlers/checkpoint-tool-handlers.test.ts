import { describe, expect, it, vi } from "vitest";

import { handleCheckpointTool } from "./checkpoint-tool-handlers.js";

type Owner = NonNullable<Parameters<typeof handleCheckpointTool>[2]>;

function owner(): Owner & { revertCurrentTransaction: ReturnType<typeof vi.fn> } {
  const revertCurrentTransaction = vi.fn((input: Record<string, unknown>) => ({
    success: true,
    ...input
  }));
  return { revertCurrentTransaction } as unknown as Owner & {
    revertCurrentTransaction: ReturnType<typeof vi.fn>;
  };
}

describe("workspace_revert paths", () => {
  it("treats a bare-string path as ONE path, never as 'revert everything'", () => {
    const o = owner();
    handleCheckpointTool(
      "workspace_revert",
      { scope: "current_submit", cause: "x", paths: "src/a.ts" },
      o
    );
    expect(o.revertCurrentTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ paths: ["src/a.ts"] })
    );
  });

  it("accepts JSON-stringified arrays", () => {
    const o = owner();
    handleCheckpointTool(
      "workspace_revert",
      { scope: "current_submit", cause: "x", paths: '["a.ts","b.ts"]' },
      o
    );
    expect(o.revertCurrentTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ paths: ["a.ts", "b.ts"] })
    );
  });

  it("omits the subset only when none was requested", () => {
    const o = owner();
    handleCheckpointTool("workspace_revert", { scope: "current_submit", cause: "x", paths: [] }, o);
    const input = o.revertCurrentTransaction.mock.calls[0]![0] as Record<string, unknown>;
    expect(input.paths).toBeUndefined();
  });

  it("fails closed on a paths value with no usable entry", () => {
    const o = owner();
    const out = JSON.parse(
      handleCheckpointTool(
        "workspace_revert",
        { scope: "current_submit", cause: "x", paths: [42] },
        o
      )!
    );
    expect(out.success).toBe(false);
    expect(o.revertCurrentTransaction).not.toHaveBeenCalled();
  });
});
