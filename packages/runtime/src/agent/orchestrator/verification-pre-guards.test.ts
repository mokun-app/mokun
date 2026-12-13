import { describe, expect, it } from "vitest";
import { parseShellCommandFromToolCall } from "./verification-pre-guards.js";

describe("verification-pre-guards", () => {
  it("reads the shell command only from shell tools", () => {
    const call = (name: string) => ({
      id: "c1",
      type: "function" as const,
      function: { name, arguments: JSON.stringify({ command: "  npm test  " }) }
    });
    expect(parseShellCommandFromToolCall(call("shell_exec"))).toBe("npm test");
    expect(parseShellCommandFromToolCall(call("workspace_read"))).toBeNull();
  });
});
