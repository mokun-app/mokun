import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  anyShellTaskRunning,
  getShellManager,
  killAllShellTasksForWorkspace
} from "./shell-task-registry.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

describe("anyShellTaskRunning", () => {
  it("leaves a background handle out of what is waited on", () => {
    const root = makeTempDirSync("mokun-shell-awaited-");
    roots.push(root);
    const manager = getShellManager(root);
    manager.start("sleep 30", 60_000);
    expect(anyShellTaskRunning()).toBe(true);
    expect(anyShellTaskRunning("awaited")).toBe(false);
    const command = manager.start("sleep 30", 60_000, { origin: "exec" });
    expect(anyShellTaskRunning("awaited")).toBe(true);
    manager.markBackgrounded(command.id);
    expect(anyShellTaskRunning("awaited")).toBe(false);
  });
});
