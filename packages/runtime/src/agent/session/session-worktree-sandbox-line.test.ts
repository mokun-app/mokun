import { afterEach, describe, expect, it } from "vitest";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../tools/shell-sandbox/index.js";
import { describeHarnessSandboxLine } from "../../tools/session-worktree.js";

afterEach(() => resetShellSandboxRuntimeConfig());

describe("describeHarnessSandboxLine", () => {
  it("follows the runtime sandbox config, not the environment", () => {
    setShellSandboxRuntimeConfig({ mode: "off" });
    expect(describeHarnessSandboxLine()).toContain("os shell sandbox off");
    setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: true });
    const line = describeHarnessSandboxLine();
    expect(line).not.toContain("os shell sandbox off");
    expect(line).toMatch(/^sandbox: os shell sandbox (on|prefer)/);
  });
});
