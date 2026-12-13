import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

const state = vi.hoisted(() => ({ mode: "prefer" as "prefer" | "off", marker: "", throws: "" }));

vi.mock("../tools/shell-sandbox/index.js", () => ({
  getShellSandboxRuntimeConfig: () => ({ mode: state.mode }),
  resolveShellSpawnPlan: (input: { env: NodeJS.ProcessEnv }) => {
    if (state.throws) throw new Error(state.throws);
    return {
      argv: [
        process.execPath,
        "-e",
        `require("node:fs").writeFileSync(${JSON.stringify(state.marker)}, "x")`
      ],
      env: input.env,
      sandboxed: false,
      passthroughReason: "bwrap unavailable"
    };
  }
}));

import { describeUnavailable, runUserCommandDetailed } from "./run-user-command.js";

describe("unattended runs without an OS sandbox", () => {
  afterEach(() => {
    state.mode = "prefer";
    state.throws = "";
  });

  it("says why a required sandbox could not be planned", async () => {
    const dir = makeTempDirSync("mokun-declined-");
    state.throws = "OS shell sandbox is required but bwrap is unavailable";
    const outcome = await runUserCommandDetailed("node", [], dir, 5_000);
    expect(outcome.result).toBeNull();
    expect(describeUnavailable("eslint", outcome)).toBe(
      "eslint not run: OS shell sandbox is required but bwrap is unavailable"
    );
  });

  it("declines to spawn and says why", async () => {
    const dir = makeTempDirSync("mokun-declined-");
    state.marker = path.join(dir, "ran.marker");
    const outcome = await runUserCommandDetailed("node", [], dir, 5_000);
    expect(outcome.result).toBeNull();
    expect(outcome.declined).toBe("not run: no OS sandbox");
    expect(describeUnavailable("eslint", outcome)).toBe("eslint not run: no OS sandbox");
    expect(existsSync(state.marker)).toBe(false);
  });

  it("runs when the user switched the sandbox off", async () => {
    const dir = makeTempDirSync("mokun-declined-");
    state.marker = path.join(dir, "ran.marker");
    state.mode = "off";
    const outcome = await runUserCommandDetailed("node", [], dir, 10_000);
    expect(outcome.declined).toBeUndefined();
    expect(existsSync(state.marker)).toBe(true);
  });
});
