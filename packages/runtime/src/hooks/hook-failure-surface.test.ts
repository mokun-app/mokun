/**
 * A hook that does not complete is never silent, a security hook can opt into
 * blocking when it does not, and a hooks file that switches itself off says so.
 */

import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { resetLoginShellEnvCache } from "../platform/login-shell-env.js";
import { runCommandHook } from "./hook-command.js";
import { invalidMatcherReason, matches } from "./hook-call-io.js";
import {
  loadProjectHooks,
  ProjectHookRunner,
  saveTrustedProjectHooksJson,
  type MokunCommandHook
} from "../agent/hooks/project-hooks.js";

const posix = describe.skipIf(process.platform === "win32");

async function trustedRunner(
  hook: Partial<MokunCommandHook> & { command: string },
  matcher = "shell_exec"
): Promise<ProjectHookRunner> {
  const root = await makeTempDir("mokun-hook-surface-");
  const configDir = await makeTempDir("mokun-hook-surface-config-");
  saveTrustedProjectHooksJson(
    configDir,
    root,
    JSON.stringify({
      enabled: true,
      hooks: { PreToolUse: [{ matcher, hooks: [{ type: "command", ...hook }] }] }
    })
  );
  return new ProjectHookRunner(root, { configDir });
}

const preToolUse = { tool_name: "shell_exec", tool_input: {} };

posix("a hook that does not complete", () => {
  it("reports a timeout through notRun", async () => {
    const root = await makeTempDir("mokun-hook-timeout-");
    const result = await runCommandHook(
      { type: "command", command: "sleep 5", timeoutMs: 300 },
      root,
      { hook_event_name: "PreToolUse" },
      "project-host"
    );
    expect(result.blocked).toBe(false);
    expect(result.notRun?.[0]).toMatch(/sleep 5.*timed out after 0\.3 s/);
  });

  it("reports a crash (exit other than 0 and 2) with its stderr", async () => {
    const root = await makeTempDir("mokun-hook-crash-");
    const result = await runCommandHook(
      { type: "command", command: "echo boom >&2; exit 3" },
      root,
      { hook_event_name: "PreToolUse" },
      "project-host"
    );
    expect(result.blocked).toBe(false);
    expect(result.notRun?.[0]).toContain("exit 3: boom");
  });

  it("does not read a verdict from output that was cut off", async () => {
    const root = await makeTempDir("mokun-hook-cut-");
    const verdict = JSON.stringify({ decision: "block", reason: "x".repeat(40_000) });
    const result = await runCommandHook(
      { type: "command", command: `printf '%s' '${verdict}'` },
      root,
      { hook_event_name: "PreToolUse" },
      "project-host"
    );
    expect(result.blocked).toBe(false);
    expect(result.notRun?.[0]).toContain("cut off before its decision could be read");
  });

  it("keeps the head of a long output, where a decision starts", async () => {
    const root = await makeTempDir("mokun-hook-head-");
    const result = await runCommandHook(
      { type: "command", command: "printf 'HEAD-'; head -c 30000 /dev/zero | tr '\\0' 'z'" },
      root,
      { hook_event_name: "UserPromptSubmit" },
      "project-host"
    );
    expect(result.additionalContext?.startsWith("HEAD-zzz")).toBe(true);
  });

  it("blocks the call when the hook is fail-closed, and only then", async () => {
    const closed = await trustedRunner({ command: "exit 3", failClosed: true });
    const blocked = await closed.run("PreToolUse", preToolUse);
    expect(blocked.blocked).toBe(true);
    expect(blocked.notRun?.[0]).toContain("exit 3");

    const open = await trustedRunner({ command: "exit 3" });
    const passed = await open.run("PreToolUse", preToolUse);
    expect(passed.blocked).toBe(false);
    expect(passed.notRun?.[0]).toContain("exit 3");
  });

  it("lets a fail-closed hook that completes go through", async () => {
    const runner = await trustedRunner({ command: "exit 0", failClosed: true });
    const result = await runner.run("PreToolUse", preToolUse);
    expect(result).toEqual({ blocked: false });
  });
});

posix("the environment a hook gets", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetLoginShellEnvCache();
  });

  it("keeps provider keys from repository hooks but not from the user's own files", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-provider");
    resetLoginShellEnvCache();
    const root = await makeTempDir("mokun-hook-env-");
    const probe = { type: "command" as const, command: 'printf "%s" "${OPENAI_API_KEY-unset}"' };
    const input = { hook_event_name: "UserPromptSubmit" };

    const project = await runCommandHook(probe, root, input, "project-host");
    const user = await runCommandHook(probe, root, input, "user-host");

    expect(project.additionalContext).toBe("unset");
    expect(user.additionalContext).toBe("sk-provider");
  });
});

describe("a hooks file that switches itself off", () => {
  it("says so when .mokun/hooks.json is not valid JSON", async () => {
    const root = await makeTempDir("mokun-hook-broken-");
    await mkdir(path.join(root, ".mokun"));
    await writeFile(path.join(root, ".mokun", "hooks.json"), "{ not json", "utf8");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const config = loadProjectHooks(root);
    expect(config.enabled).toBe(false);
    expect(config.loadError).toContain(".mokun/hooks.json could not be read");
    expect(warn).toHaveBeenCalled();

    const runner = new ProjectHookRunner(root, { configDir: await makeTempDir("mokun-cfg-") });
    const first = await runner.run("SessionStart", {});
    const second = await runner.run("SessionStart", {});
    warn.mockRestore();
    expect(first.notRun?.[0]).toContain("could not be read");
    expect(second.notRun).toBeUndefined();
  });

  it("says so when a matcher is not a valid pattern", async () => {
    const runner = await trustedRunner({ command: "exit 0" }, "shell_(exec");
    const first = await runner.run("PreToolUse", preToolUse);
    expect(first.notRun?.[0]).toContain('hook matcher "shell_(exec" is not a valid pattern');
    expect((await runner.run("PreToolUse", preToolUse)).notRun).toBeUndefined();
  });

  it("leaves valid matchers alone", () => {
    expect(invalidMatcherReason("shell_exec|shell_start")).toBeUndefined();
    expect(invalidMatcherReason("^mcp_.*_write$")).toBeUndefined();
    expect(matches("^mcp_.*_write$", "PreToolUse", { tool_name: "mcp_a_write" })).toBe(true);
    // A model-chosen name is cut before a repo-chosen pattern sees it.
    expect(matches("x$", "PreToolUse", { tool_name: `${"a".repeat(500)}x` })).toBe(false);
  });
});
