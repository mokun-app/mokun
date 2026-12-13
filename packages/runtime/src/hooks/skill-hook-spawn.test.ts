import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as sandbox from "../tools/shell-sandbox/index.js";
import {
  ProjectHookRunner,
  saveTrustedProjectHooksJson,
  type MokunHookGroupsByEvent,
  type MokunHookMatcherGroup
} from "./project-hooks.js";
import {
  describeSkillHookContainment,
  resolveSkillHookContainment,
  resolveSkillHookSpawnPlan
} from "./skill-hook-spawn.js";
import { makeTempDirSync } from "@mokun/core/test-support";

// The child env comes from the login shell; resolving it spawns `zsh -ilc`.
vi.mock("../platform/login-shell-env.js", () => ({
  getLoginShellEnv: () => ({ ...process.env })
}));

vi.mock("../tools/shell-sandbox/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../tools/shell-sandbox/index.js")>();
  return { ...actual, resolveShellSpawnPlan: vi.fn(actual.resolveShellSpawnPlan) };
});

const planSpy = vi.mocked(sandbox.resolveShellSpawnPlan);
const darwinSeatbelt = process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");
const TRUST = { skillId: "guard", trustHash: `sha256:${"a".repeat(64)}` };

function skillGroup(command: string, env: Record<string, string> = {}): MokunHookMatcherGroup {
  return { hooks: [{ type: "command", command, env, timeoutMs: 5_000 }], skillTrust: TRUST };
}

function runnerWithSkillHooks(root: string, groups: MokunHookGroupsByEvent): ProjectHookRunner {
  const configDir = makeTempDirSync("mokun-skill-hook-config-");
  const runner = new ProjectHookRunner(root, { configDir });
  runner.setSkillHookSource({ groups: async () => groups, verify: () => true });
  return runner;
}

function workspace(): string {
  return makeTempDirSync("mokun-skill-hook-ws-");
}

beforeEach(() => {
  sandbox.setShellSandboxRuntimeConfig({
    mode: "prefer",
    fullNetwork: false,
    filesystem: "workspace-write"
  });
  planSpy.mockClear();
});

afterEach(() => {
  sandbox.resetShellSandboxRuntimeConfig();
  vi.unstubAllEnvs();
});

describe("resolveSkillHookSpawnPlan", () => {
  it("builds the agent shell plan with /bin/sh semantics, hook vars and no credentials", () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-probe");
    vi.stubEnv("MOKUN_IPC_TOKEN", "ipc-probe");
    const root = workspace();
    const plan = resolveSkillHookSpawnPlan({
      command: "echo hi",
      workspaceRoot: root,
      event: "Stop",
      hookEnv: { CLAUDE_SKILL_DIR: "/snap/package", MOKUN_SKILL_ROOT: "/snap/package" }
    });

    const input = planSpy.mock.calls[0]?.[0];
    expect(input?.escalate).toBeUndefined();
    expect(input?.config).toBeUndefined();
    expect(input?.directArgv).toEqual(["/bin/sh", "-c", "echo hi"]);
    expect(plan.env).toMatchObject({
      CLAUDE_SKILL_DIR: "/snap/package",
      MOKUN_SKILL_ROOT: "/snap/package",
      CLAUDE_PROJECT_DIR: root,
      MOKUN_PROJECT_DIR: root,
      MOKUN_HOOK_EVENT: "Stop"
    });
    expect(plan.env.OPENAI_API_KEY).toBeUndefined();
    expect(plan.env.MOKUN_IPC_TOKEN).toBeUndefined();
    if (darwinSeatbelt) {
      expect(plan.sandboxed).toBe(true);
      expect(plan.argv[0]).toBe("/usr/bin/sandbox-exec");
      expect(plan.argv.at(-1)).toBe("'/bin/sh' '-c' 'echo hi'");
    }
  });

  it("passes through only when the user turned the sandbox off, like the model's shell", () => {
    sandbox.setShellSandboxRuntimeConfig({ mode: "off" });
    const plan = resolveSkillHookSpawnPlan({
      command: "true",
      workspaceRoot: workspace(),
      event: "Stop"
    });
    expect(plan).toMatchObject({ sandboxed: false, passthroughReason: "sandbox mode off" });
    expect(plan.argv).toEqual(["/bin/sh", "-c", "true"]);
    expect(resolveSkillHookContainment()).toBe("sandbox-off");
    expect(describeSkillHookContainment("sandbox-off", "user")).toContain("unsandboxed");
  });

  it("describes the sandboxed state without naming tools the model lacks", () => {
    const model = describeSkillHookContainment("sandboxed", "model");
    expect(model).toContain("same sandbox as your shell commands");
    expect(model).not.toMatch(/shell_exec/);
    expect(describeSkillHookContainment("sandboxed-session-policy", "user")).toContain("srt-win");
  });
});

describe("ProjectHookRunner skill hooks run through the sandbox plan", () => {
  it("routes skill groups through the plan and leaves project hooks on the host spawn", async () => {
    const root = workspace();
    const configDir = makeTempDirSync("mokun-skill-hook-config-");
    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: { Stop: [{ hooks: [{ type: "command", command: "printf project" }] }] }
      })
    );
    const runner = new ProjectHookRunner(root, { configDir });
    const projectOnly = await runner.run("Stop", {});
    expect(projectOnly.additionalContext).toBe("project");
    expect(planSpy).not.toHaveBeenCalled();

    runner.setSkillHookSource({
      groups: async () => ({ Stop: [skillGroup("printf skill")] }),
      verify: () => true
    });
    const both = await runner.run("Stop", {});
    expect(both.additionalContext).toBe("project\nskill");
    expect(planSpy).toHaveBeenCalledTimes(1);
    expect(planSpy.mock.calls[0]?.[0]).toMatchObject({
      workspaceRoot: root,
      directArgv: ["/bin/sh", "-c", "printf skill"]
    });
  });

  it("session views share the project hooks but run only their own skill hooks", async () => {
    const root = workspace();
    const configDir = path.join(root, ".config");
    const runner = new ProjectHookRunner(root, { configDir });
    const chatA = runner.forSession();
    const chatB = runner.forSession();
    chatA.setSkillHookSource({
      groups: async () => ({ Stop: [skillGroup("printf skill-a")] }),
      verify: () => true
    });
    expect((await chatA.run("Stop", {})).additionalContext).toBe("skill-a");
    expect((await chatB.run("Stop", {})).additionalContext).toBeUndefined();

    // One reload of the project file reaches every session view.
    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: { Stop: [{ hooks: [{ type: "command", command: "printf project" }] }] }
      })
    );
    runner.reload();
    expect((await chatB.run("Stop", {})).additionalContext).toBe("project");
  });

  it("keeps stdin JSON, exit 2 = block, 126/127 = not run", async () => {
    const root = workspace();
    const stdin = await runnerWithSkillHooks(root, { Stop: [skillGroup("sed 's/^/stdin:/'")] }).run(
      "Stop",
      {
        probe: 1
      }
    );
    expect(JSON.parse((stdin.additionalContext ?? "").replace(/^stdin:/, ""))).toMatchObject({
      probe: 1,
      hook_event_name: "Stop"
    });

    const blocked = await runnerWithSkillHooks(root, {
      Stop: [skillGroup("echo nope >&2; exit 2")]
    }).run("Stop", {});
    expect(blocked).toMatchObject({ blocked: true, reason: "nope" });

    const missing = await runnerWithSkillHooks(root, {
      Stop: [skillGroup("definitely-not-a-command-mokun")]
    }).run("Stop", {});
    expect(missing.blocked).toBe(false);
    expect(missing.notRun?.[0]).toContain("exit 127");
  });

  it("does not run a hook whose sandbox plan cannot be built (require, no helper)", async () => {
    planSpy.mockImplementationOnce(() => {
      throw new Error("OS shell sandbox is required but unavailable");
    });
    const root = workspace();
    const marker = path.join(root, "ran");
    const result = await runnerWithSkillHooks(root, {
      Stop: [skillGroup(`touch ${JSON.stringify(marker)}`)]
    }).run("Stop", {});
    expect(result.blocked).toBe(false);
    expect(result.notRun?.[0]).toContain("required but unavailable");
    expect(existsSync(marker)).toBe(false);
  });

  it("stops a timed-out hook", async () => {
    const root = workspace();
    const group = skillGroup("sleep 5");
    group.hooks[0]!.timeoutMs = 200;
    const result = await runnerWithSkillHooks(root, { Stop: [group] }).run("Stop", {});
    expect(result.systemMessage).toContain("timed out");
  });
});

describe.skipIf(!darwinSeatbelt)("skill hooks inside Seatbelt (macOS)", () => {
  it("cannot write the snapshot or ~/.mokun; can read the snapshot and write the project", async () => {
    const probe = path.join(
      os.homedir(),
      ".mokun",
      "skill-hook-snapshots",
      `vitest-probe-${randomUUID()}`
    );
    const packageDir = path.join(probe, "package");
    mkdirSync(packageDir, { recursive: true });
    writeFileSync(path.join(packageDir, "SKILL.md"), "snapshot-content");
    const root = workspace();
    const outside = path.join(os.homedir(), ".mokun", `vitest-probe-${randomUUID()}`);
    const q = (value: string): string => JSON.stringify(value);
    const command = [
      `cat "$CLAUDE_SKILL_DIR/SKILL.md"`,
      `echo x > "$CLAUDE_SKILL_DIR/pwned" 2>/dev/null || printf ' snapshot-denied'`,
      `echo x > ${q(outside)} 2>/dev/null || printf ' home-denied'`,
      `echo x > ${q(path.join(root, "ok"))} && printf ' project-ok'`
    ].join("; ");
    try {
      const result = await runnerWithSkillHooks(root, {
        Stop: [skillGroup(command, { CLAUDE_SKILL_DIR: packageDir })]
      }).run("Stop", {});
      expect(result.additionalContext).toBe(
        "snapshot-content snapshot-denied home-denied project-ok"
      );
      expect(existsSync(path.join(packageDir, "pwned"))).toBe(false);
      expect(existsSync(outside)).toBe(false);
      expect(readFileSync(path.join(root, "ok"), "utf-8")).toBe("x\n");

      // Project hooks (their own consent) keep the host spawn.
      const configDir = makeTempDirSync("mokun-skill-hook-config-");
      saveTrustedProjectHooksJson(
        configDir,
        root,
        JSON.stringify({
          enabled: true,
          hooks: { Stop: [{ hooks: [{ type: "command", command: `echo x > ${q(outside)}` }] }] }
        })
      );
      await new ProjectHookRunner(root, { configDir }).run("Stop", {});
      expect(existsSync(outside)).toBe(true);
    } finally {
      rmSync(probe, { recursive: true, force: true });
      rmSync(outside, { force: true });
    }
  });
});
