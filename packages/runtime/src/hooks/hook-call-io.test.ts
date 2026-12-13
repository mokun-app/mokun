import { describe, expect, it } from "vitest";
import { toolExecutionFailed } from "./hook-call-io.js";

describe("toolExecutionFailed", () => {
  it("reads only the executor's own failure line, whatever script the rest is in", () => {
    expect(
      toolExecutionFailed("[tool shell_exec execution failed: 接続できません]", "shell_exec")
    ).toBe(true);
    expect(toolExecutionFailed("[tool shell_exec execution failed: сбой]", "workspace_read")).toBe(
      false
    );
    expect(toolExecutionFailed("Der Build ist failed: [tool x] nicht gefunden", "x")).toBe(false);
    expect(toolExecutionFailed("構築に失敗しました [tool failed]", "x")).toBe(false);
  });
});
