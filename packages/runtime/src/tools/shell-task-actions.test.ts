import { describe, expect, it } from "vitest";
import {
  resolveEffectiveShellToolName,
  resolveShellTaskHandlerName
} from "./shell-task-actions.js";

describe("resolveEffectiveShellToolName", () => {
  it("resolves shell_task by action from raw wire JSON and parsed args", () => {
    expect(resolveEffectiveShellToolName("shell_task", '{"action":"wait","task_id":"t"}')).toBe(
      "shell_wait"
    );
    expect(resolveEffectiveShellToolName("shell_task", { action: "read" })).toBe("shell_read");
    expect(resolveEffectiveShellToolName("shell_task", { action: " KILL " })).toBe("shell_kill");
    expect(resolveEffectiveShellToolName("shell_task", { action: "list" })).toBe("shell_list");
    expect(resolveEffectiveShellToolName("shell_task", { action: "stdin" })).toBe("shell_stdin");
  });

  it("keeps shell_task when the action is missing, unknown, or the args are unparseable", () => {
    expect(resolveEffectiveShellToolName("shell_task", { action: "restart" })).toBe("shell_task");
    expect(resolveEffectiveShellToolName("shell_task", "{}")).toBe("shell_task");
    expect(resolveEffectiveShellToolName("shell_task", "not json")).toBe("shell_task");
    expect(resolveEffectiveShellToolName("shell_task", undefined)).toBe("shell_task");
  });

  it("returns every other name unchanged, including legacy lifecycle names", () => {
    expect(resolveEffectiveShellToolName("shell_wait", { action: "kill" })).toBe("shell_wait");
    expect(resolveEffectiveShellToolName("shell_exec", '{"command":"ls"}')).toBe("shell_exec");
  });

  it("shares its action table with resolveShellTaskHandlerName", () => {
    for (const action of ["read", "wait", "stdin", "kill", "list"]) {
      expect(resolveEffectiveShellToolName("shell_task", { action })).toBe(
        resolveShellTaskHandlerName(action)
      );
    }
  });
});
