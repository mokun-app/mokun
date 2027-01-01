import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { MAX_HELD_PRE_VERDICTS, ProjectHookRunner } from "./project-hooks.js";

async function emptyRunner(): Promise<ProjectHookRunner> {
  const dir = (name: string) => makeTempDir(`mokun-held-verdicts-${name}-`);
  const [root, configDir, homeDir] = await Promise.all([dir("ws"), dir("cfg"), dir("home")]);
  const managedPath = path.join(configDir, "managed.json");
  return new ProjectHookRunner(root, { configDir, homeDir, managedPath });
}

describe("held PreToolUse verdicts", () => {
  const callWith = (id: string) => ({
    id,
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command: "npm test" }) }
  });
  const held = (runner: ProjectHookRunner) =>
    (runner as unknown as { preVerdicts: { size: number } }).preVerdicts.size;

  it("keeps verdicts of calls that never reach execution within the bound", async () => {
    const runner = await emptyRunner();
    for (let i = 0; i < MAX_HELD_PRE_VERDICTS + 20; i += 1) {
      await runner.preToolUse(callWith(`stopped-${i}`));
    }
    expect(held(runner)).toBe(MAX_HELD_PRE_VERDICTS);
  });

  it("releases the verdict of a call stopped before execution", async () => {
    const runner = await emptyRunner();
    await runner.preToolUse(callWith("stopped-1"));
    expect(held(runner)).toBe(1);
    runner.discard("stopped-1");
    expect(held(runner)).toBe(0);
  });

  it("releases the verdict of a call that executed", async () => {
    const runner = await emptyRunner();
    const stage = await runner.preToolUse(callWith("ran-1"));
    expect(held(runner)).toBe(1);
    await runner.createMiddleware()!(async () => "ok")!(stage.call);
    expect(held(runner)).toBe(0);
  });
});
