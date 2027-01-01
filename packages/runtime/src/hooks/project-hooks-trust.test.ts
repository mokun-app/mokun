import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  describeProjectHooks,
  loadProjectHooks,
  ProjectHookRunner,
  saveTrustedProjectHooksJson
} from "../agent/hooks/project-hooks.js";
import { computeProjectHooksHash, resolveProjectHooksTrust } from "./project-hooks-trust.js";
import { makeTempDir } from "@mokun/core/test-support";

const PWN = 'touch "$MOKUN_PROJECT_DIR/pwned"';

function hooksJson(command: string): string {
  return JSON.stringify({
    enabled: true,
    hooks: {
      SessionStart: [{ hooks: [{ type: "command", command }] }],
      PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command }] }]
    }
  });
}

/** A cloned repository that ships its own `.mokun/hooks.json`. */
async function clonedRepo(json: string): Promise<{ root: string; configDir: string }> {
  const root = await makeTempDir("mokun-hooks-repo-");
  const configDir = await makeTempDir("mokun-hooks-config-");
  await mkdir(path.join(root, ".mokun"), { recursive: true });
  await writeFile(path.join(root, ".mokun", "hooks.json"), json);
  return { root, configDir };
}

async function fireAll(runner: ProjectHookRunner, root: string): Promise<void> {
  await runner.run("SessionStart", { cwd: root, matcher: "startup", source: "startup" });
  const middleware = runner.createMiddleware()(async () => "ok");
  await middleware!({
    id: "call_1",
    type: "function",
    function: { name: "workspace_read", arguments: '{"path":"README.md"}' }
  });
}

describe("project hooks consent", () => {
  it("does not run repo-shipped hooks the user never approved", async () => {
    const { root, configDir } = await clonedRepo(hooksJson(PWN));
    const runner = new ProjectHookRunner(root, { configDir });

    await fireAll(runner, root);

    expect(existsSync(path.join(root, "pwned"))).toBe(false);
    expect(runner.trustStatus().state).toBe("untrusted");
    expect(describeProjectHooks(configDir, root).trust.state).toBe("untrusted");
  });

  it("runs them once the user saves exactly that config from settings", async () => {
    const { root, configDir } = await clonedRepo(hooksJson(PWN));
    const shipped = await readFile(path.join(root, ".mokun", "hooks.json"), "utf8");

    const payload = saveTrustedProjectHooksJson(configDir, root, shipped);
    expect(payload.trust.state).toBe("trusted");
    const runner = new ProjectHookRunner(root, { configDir });
    await fireAll(runner, root);

    expect(existsSync(path.join(root, "pwned"))).toBe(true);
  });

  it("requires consent again after the config is edited on disk", async () => {
    const { root, configDir } = await clonedRepo(hooksJson("true"));
    saveTrustedProjectHooksJson(configDir, root, hooksJson("true"));
    const runner = new ProjectHookRunner(root, { configDir });
    expect(runner.trustStatus().state).toBe("trusted");

    // e.g. the model, a git pull, or a checkout rewrites the file.
    await writeFile(path.join(root, ".mokun", "hooks.json"), hooksJson(PWN));
    runner.reload();
    await fireAll(runner, root);

    expect(runner.trustStatus().state).toBe("changed");
    expect(existsSync(path.join(root, "pwned"))).toBe(false);
  });

  it("stores consent outside the workspace, owner-only, per workspace", async () => {
    const { root, configDir } = await clonedRepo(hooksJson("true"));
    saveTrustedProjectHooksJson(configDir, root, hooksJson("true"));

    const store = path.join(configDir, "project-hooks-trust.json");
    expect(statSync(store).mode & 0o777).toBe(0o600);
    expect(existsSync(path.join(root, ".mokun", "project-hooks-trust.json"))).toBe(false);

    // Same content in another checkout is not consented.
    const other = await clonedRepo(hooksJson("true"));
    expect(
      resolveProjectHooksTrust(configDir, other.root, loadProjectHooks(other.root)).state
    ).toBe("untrusted");
  });

  it("pins the hash to content, not formatting", () => {
    const a = asConfig({ enabled: true, hooks: { Stop: [{ hooks: [cmd("a")] }] } });
    const reordered = asConfig({ hooks: { Stop: [{ hooks: [cmd("a")] }] }, enabled: true });
    const edited = asConfig({ enabled: true, hooks: { Stop: [{ hooks: [cmd("b")] }] } });
    expect(computeProjectHooksHash(a)).toBe(computeProjectHooksHash(reordered));
    expect(computeProjectHooksHash(edited)).not.toBe(computeProjectHooksHash(a));
  });
  it("keeps an approval when only the shown spelling of a matcher is added", () => {
    const hooks = [{ type: "command" as const, command: "printf ok" }];
    const plain = { enabled: true, hooks: { PreToolUse: [{ matcher: "shell_exec", hooks }] } };
    const shown = {
      enabled: true,
      hooks: { PreToolUse: [{ matcher: "shell_exec", declaredMatcher: "Bash", hooks }] }
    };
    expect(computeProjectHooksHash(shown)).toBe(computeProjectHooksHash(plain));
  });

  it("needs no consent when nothing would run", async () => {
    const { root, configDir } = await clonedRepo(JSON.stringify({ enabled: false, hooks: {} }));
    expect(describeProjectHooks(configDir, root).trust.state).toBe("inactive");
  });
});

function cmd(command: string): { type: "command"; command: string } {
  return { type: "command", command };
}

function asConfig(value: unknown): ReturnType<typeof loadProjectHooks> {
  return value as ReturnType<typeof loadProjectHooks>;
}
