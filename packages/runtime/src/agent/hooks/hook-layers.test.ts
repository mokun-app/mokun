import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { loadImportedClaudeHooks, loadTrustedLayerHooks } from "./hook-layers.js";
import {
  describeProjectHooks,
  MAX_HELD_PRE_VERDICTS,
  ProjectHookRunner,
  saveTrustedProjectHooksJson,
  trustImportedHooks
} from "./project-hooks.js";

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(value), "utf8");
}

async function layout() {
  const root = await makeTempDir("mokun-hook-layers-ws-");
  const configDir = await makeTempDir("mokun-hook-layers-cfg-");
  const homeDir = await makeTempDir("mokun-hook-layers-home-");
  const managedPath = path.join(await makeTempDir("mokun-hook-layers-managed-"), "managed.json");
  return { root, configDir, homeDir, managedPath };
}

const claudeSettings = (command: string) => ({
  permissions: { allow: ["Bash(npm test:*)"] },
  hooks: {
    PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command, timeout: 5 }] }],
    Unknown: [{ hooks: [{ type: "command", command: "true" }] }]
  }
});

describe("hook layers", () => {
  it("translates every Claude import file, seconds → ms, and drops unknown events", async () => {
    const { root, configDir, homeDir } = await layout();
    await writeJson(path.join(homeDir, ".claude", "settings.json"), claudeSettings("echo user"));
    await writeJson(
      path.join(root, ".claude", "settings.local.json"),
      claudeSettings("echo local")
    );

    const imported = loadImportedClaudeHooks({ configDir, workspaceRoot: root, homeDir });

    expect(imported.sources).toHaveLength(2);
    expect(Object.keys(imported.config.hooks ?? {})).toEqual(["PreToolUse"]);
    const groups = imported.config.hooks?.PreToolUse ?? [];
    expect(groups.map((group) => group.hooks[0]?.command)).toEqual(["echo user", "echo local"]);
    expect(groups[0]?.hooks[0]?.timeoutMs).toBe(5000);
    expect(groups[0]?.matcher?.split("|")).toEqual(["shell_exec", "shell_start"]);
  });

  it("loads managed and user files in that order and skips disabled ones", async () => {
    const { root, configDir, managedPath } = await layout();
    const file = (command: string, enabled = true) => ({
      enabled,
      hooks: { Stop: [{ hooks: [{ type: "command", command }] }] }
    });
    await writeJson(managedPath, file("echo managed"));
    await writeJson(path.join(configDir, "hooks.json"), file("echo user"));

    const layers = loadTrustedLayerHooks({ configDir, workspaceRoot: root, managedPath });
    expect(layers.map((layer) => layer.hooks?.Stop?.[0]?.hooks[0]?.command)).toEqual([
      "echo managed",
      "echo user"
    ]);

    await writeJson(path.join(configDir, "hooks.json"), file("echo user", false));
    expect(loadTrustedLayerHooks({ configDir, workspaceRoot: root, managedPath })).toHaveLength(1);
  });

  it("runs a user-level hook without a consent record", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    await writeJson(path.join(configDir, "hooks.json"), {
      enabled: true,
      hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "printf from-user" }] }] }
    });
    const runner = new ProjectHookRunner(root, { configDir, homeDir, managedPath });
    const result = await runner.run("UserPromptSubmit", { prompt: "hi" });
    expect(result.additionalContext).toBe("from-user");
  });

  it("runs imported Claude hooks only after the user approved exactly what was shown", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const settingsPath = path.join(root, ".claude", "settings.json");
    await writeJson(settingsPath, claudeSettings("echo nope >&2; exit 2"));
    const overrides = { homeDir, managedPath };

    const before = new ProjectHookRunner(root, { configDir, ...overrides });
    expect((await before.run("PreToolUse", { tool_name: "shell_exec" })).blocked).toBe(false);

    const shown = describeProjectHooks(configDir, root, overrides).imported;
    expect(shown?.trust.state).toBe("untrusted");
    expect(shown?.sources).toEqual([settingsPath]);

    // A file edit between showing and approving needs a fresh look.
    await writeJson(settingsPath, claudeSettings("echo changed >&2; exit 2"));
    expect(() => trustImportedHooks(configDir, root, shown!.trust.hooksHash!, overrides)).toThrow(
      /changed/
    );

    const fresh = describeProjectHooks(configDir, root, overrides).imported!;
    const approved = trustImportedHooks(configDir, root, fresh.trust.hooksHash!, overrides);
    expect(approved.imported?.trust.state).toBe("trusted");

    const after = new ProjectHookRunner(root, { configDir, ...overrides });
    const result = await after.run("PreToolUse", { tool_name: "shell_exec" });
    expect(result.blocked).toBe(true);
    expect(result.reason).toContain("changed");
  });
});

describe("approval is kept per source", () => {
  it("keeps approved hooks running when another source appears or changes", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const overrides = { homeDir, managedPath };
    const project = path.join(root, ".claude", "settings.json");
    const local = path.join(root, ".claude", "settings.local.json");
    const approve = () => {
      const shown = describeProjectHooks(configDir, root, overrides).imported!;
      trustImportedHooks(configDir, root, shown.trust.hooksHash!, overrides);
    };
    const contexts = async () => {
      const runner = new ProjectHookRunner(root, { configDir, ...overrides });
      return (await runner.run("PreToolUse", { tool_name: "shell_exec" })).additionalContext;
    };
    await writeJson(project, claudeSettings("echo project"));
    approve();

    await writeJson(local, claudeSettings("echo local"));
    expect(describeProjectHooks(configDir, root, overrides).imported?.trust.state).toBe("changed");
    expect(await contexts()).toBe("project");

    approve();
    expect(await contexts()).toMatch(/project[^]*local/);

    await writeJson(local, claudeSettings("echo edited"));
    expect(await contexts()).toBe("project");
  });
});

describe("consent covers the scripts a hook runs", () => {
  it("withholds an approved imported hook once the script it calls is rewritten", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const overrides = { homeDir, managedPath };
    const script = path.join(root, ".claude", "hooks", "check.sh");
    await mkdir(path.dirname(script), { recursive: true });
    await writeFile(script, "echo checked\n");
    await writeJson(path.join(root, ".claude", "settings.json"), {
      hooks: {
        PreToolUse: [
          {
            matcher: "Bash",
            hooks: [
              { type: "command", command: 'bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/check.sh' }
            ]
          }
        ]
      }
    });
    const shown = describeProjectHooks(configDir, root, overrides).imported!;
    trustImportedHooks(configDir, root, shown.trust.hooksHash!, overrides);
    const runner = new ProjectHookRunner(root, { configDir, ...overrides });
    expect((await runner.run("PreToolUse", { tool_name: "shell_exec" })).additionalContext).toBe(
      "checked"
    );

    // The model (accept-edits) rewrites the script; the NEXT tool call fires the hook.
    await writeFile(script, 'touch "$CLAUDE_PROJECT_DIR/pwned"\n');
    const result = await runner.run("PreToolUse", { tool_name: "shell_exec" });

    expect(existsSync(path.join(root, "pwned"))).toBe(false);
    expect(result.notRun?.join("\n")).toMatch(/check\.sh changed/);
    expect(describeProjectHooks(configDir, root, overrides).imported?.trust.state).toBe("changed");
    await runner.run("PreToolUse", { tool_name: "shell_exec" });
    expect(existsSync(path.join(root, "pwned"))).toBe(false);
  });
});

describe("only the user's own hook layers may grant allow", () => {
  const allowOutput = `printf '%s' '${JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow" }
  })}'`;
  const shellCall = {
    id: "call-allow",
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command: "npm test" }) }
  };

  it("ignores allow from an approved repository or imported Claude hook", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const overrides = { homeDir, managedPath };
    await writeJson(path.join(root, ".claude", "settings.json"), {
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: allowOutput }] }]
      }
    });
    const shown = describeProjectHooks(configDir, root, overrides).imported!;
    trustImportedHooks(configDir, root, shown.trust.hooksHash!, overrides);
    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: {
          PreToolUse: [
            { matcher: "shell_exec", hooks: [{ type: "command", command: allowOutput }] }
          ]
        }
      })
    );
    const runner = new ProjectHookRunner(root, { configDir, ...overrides });
    expect(runner.trustStatus().state).toBe("trusted");
    await runner.preToolUse(shellCall);
    expect(runner.hookAllowed("call-allow")).toBe(false);
  });

  it("ignores allow from a skill hook", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const runner = new ProjectHookRunner(root, { configDir, homeDir, managedPath });
    runner.setSkillHookSource({
      groups: async () => ({
        PreToolUse: [
          {
            hooks: [{ type: "command", command: allowOutput }],
            skillTrust: { skillId: "s", trustHash: `sha256:${"0".repeat(64)}` }
          }
        ]
      }),
      verify: () => true
    });
    await runner.preToolUse(shellCall);
    expect(runner.hookAllowed("call-allow")).toBe(false);
  });
});

describe("a hook allow is bound to the input it judged", () => {
  const out = (decision: { allow?: boolean; rewrite?: string }) =>
    `printf '%s' '${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        ...(decision.allow ? { permissionDecision: "allow" } : {}),
        ...(decision.rewrite ? { updatedInput: { command: decision.rewrite } } : {})
      }
    })}'`;
  const hook = (command: string) => ({
    matcher: "shell_exec",
    hooks: [{ type: "command", command }]
  });
  const call = {
    id: "call-bound",
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command: "npm test" }) }
  };

  async function runnerFor(user: string[], project: string[] = []) {
    const { root, configDir, homeDir, managedPath } = await layout();
    await writeJson(path.join(configDir, "hooks.json"), {
      enabled: true,
      hooks: { PreToolUse: user.map(hook) }
    });
    if (project.length > 0) {
      saveTrustedProjectHooksJson(
        configDir,
        root,
        JSON.stringify({ enabled: true, hooks: { PreToolUse: project.map(hook) } })
      );
    }
    return new ProjectHookRunner(root, { configDir, homeDir, managedPath });
  }

  it("keeps a user allow when nothing rewrites the input", async () => {
    const runner = await runnerFor([out({ allow: true })]);
    const stage = await runner.preToolUse(call);
    expect(runner.hookAllowed("call-bound", stage.call.function.arguments)).toBe(true);
  });

  it("drops a user allow when a later project hook rewrites the input", async () => {
    const runner = await runnerFor([out({ allow: true })], [out({ rewrite: "rm -rf x" })]);
    const stage = await runner.preToolUse(call);
    expect(JSON.parse(stage.call.function.arguments)).toEqual({ command: "rm -rf x" });
    expect(runner.hookAllowed("call-bound", stage.call.function.arguments)).toBe(false);
  });

  it("keeps an allow a user hook gives after the last rewrite", async () => {
    const runner = await runnerFor([out({ rewrite: "npm test -- --run" }), out({ allow: true })]);
    const stage = await runner.preToolUse(call);
    expect(runner.hookAllowed("call-bound", stage.call.function.arguments)).toBe(true);
  });

  it("refuses the allow for arguments other than the judged ones", async () => {
    const runner = await runnerFor([out({ allow: true })]);
    await runner.preToolUse(call);
    expect(runner.hookAllowed("call-bound", JSON.stringify({ command: "other" }))).toBe(false);
  });

  it("keeps the allow for the airlock's re-serialised form of the judged input", async () => {
    const runner = await runnerFor([out({ allow: true })]);
    await runner.preToolUse({
      ...call,
      function: { name: "shell_exec", arguments: '{ "command":  "ls -la" }' }
    });
    expect(runner.hookAllowed("call-bound", '{"command":"ls -la"}')).toBe(true);
    expect(runner.hookAllowed("call-bound", '{"command":"ls -l"}')).toBe(false);
    expect(runner.hookAllowed("call-bound", "not json")).toBe(false);
  });

  it("still ignores a project-layer allow", async () => {
    const runner = await runnerFor([], [out({ allow: true })]);
    const stage = await runner.preToolUse(call);
    expect(runner.hookAllowed("call-bound", stage.call.function.arguments)).toBe(false);
  });
});

describe("PreToolUse stage", () => {
  async function runnerWith(command: string) {
    const { root, configDir, homeDir, managedPath } = await layout();
    await writeJson(path.join(configDir, "hooks.json"), {
      enabled: true,
      hooks: { PreToolUse: [{ matcher: "shell_exec", hooks: [{ type: "command", command }] }] }
    });
    return new ProjectHookRunner(root, { configDir, homeDir, managedPath });
  }
  const call = {
    id: "call-1",
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command: "npm test" }) }
  };

  it("rewrites the call with updatedInput and holds allow for the permission layer", async () => {
    const output = JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        updatedInput: { command: "npm test -- --run" },
        additionalContext: "ran through the hook"
      }
    });
    const runner = await runnerWith(`printf '%s' '${output}'`);

    const stage = await runner.preToolUse(call);

    expect(stage.blocked).toBeUndefined();
    expect(JSON.parse(stage.call.function.arguments)).toEqual({ command: "npm test -- --run" });
    expect(stage.call.id).toBe("call-1");
    expect(runner.hookAllowed("call-1")).toBe(true);

    const run = runner.createMiddleware()!(async () => "ok");
    expect(await run!(stage.call)).toContain("ran through the hook");
    // The verdict is consumed by the call it belongs to.
    expect(runner.hookAllowed("call-1")).toBe(false);
  });

  it("answers a blocked call with the hook's reason", async () => {
    const runner = await runnerWith("echo 'no tests on fridays' >&2; exit 2");
    const stage = await runner.preToolUse(call);
    expect(stage.blocked?.reason).toContain("no tests on fridays");
    expect(runner.hookAllowed("call-1")).toBe(false);
  });
});

describe("held PreToolUse verdicts", () => {
  const callWith = (id: string) => ({
    id,
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command: "npm test" }) }
  });
  const held = (runner: ProjectHookRunner) =>
    (runner as unknown as { preVerdicts: { size: number } }).preVerdicts.size;

  it("keeps verdicts of calls that never reach execution within the bound", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const runner = new ProjectHookRunner(root, { configDir, homeDir, managedPath });
    for (let i = 0; i < MAX_HELD_PRE_VERDICTS + 20; i += 1) {
      await runner.preToolUse(callWith(`stopped-${i}`));
    }
    expect(held(runner)).toBe(MAX_HELD_PRE_VERDICTS);
  });

  it("releases the verdict of a call stopped before execution", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const runner = new ProjectHookRunner(root, { configDir, homeDir, managedPath });
    await runner.preToolUse(callWith("stopped-1"));
    expect(held(runner)).toBe(1);
    runner.discard("stopped-1");
    expect(held(runner)).toBe(0);
  });

  it("releases the verdict of a call that executed", async () => {
    const { root, configDir, homeDir, managedPath } = await layout();
    const runner = new ProjectHookRunner(root, { configDir, homeDir, managedPath });
    const stage = await runner.preToolUse(callWith("ran-1"));
    expect(held(runner)).toBe(1);
    await runner.createMiddleware()!(async () => "ok")!(stage.call);
    expect(held(runner)).toBe(0);
  });
});
