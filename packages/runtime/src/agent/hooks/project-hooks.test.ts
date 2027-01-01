import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  loadProjectHooks,
  ProjectHookRunner,
  saveProjectHooksJson,
  saveTrustedProjectHooksJson
} from "./project-hooks.js";
import { makeTempDir } from "@mokun/core/test-support";
import { attachUiDiff, extractUiDiff } from "../../tools/workspace-write/diff-preview.js";

/** Mokun's global config dir for one test — where the user's hooks consent lives. */
async function userConfigDir(): Promise<string> {
  return makeTempDir("mokun-hooks-config-");
}

describe("ProjectHookRunner", () => {
  it("blocks PreToolUse when a command hook exits with code 2", async () => {
    const root = await makeTempDir("mokun-hooks-");
    const configDir = await userConfigDir();
    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: {
          PreToolUse: [
            {
              matcher: "shell_exec",
              hooks: [{ type: "command", command: "echo blocked >&2; exit 2" }]
            }
          ]
        }
      })
    );

    const runner = new ProjectHookRunner(root, { configDir });
    const result = await runner.run("PreToolUse", { tool_name: "shell_exec", tool_input: {} });

    expect(result.blocked).toBe(true);
    expect(result.reason).toContain("blocked");
  });

  it("passes stdout text through as additional context", async () => {
    const root = await makeTempDir("mokun-hooks-");
    const configDir = await userConfigDir();
    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: {
          UserPromptSubmit: [
            { hooks: [{ type: "command", command: "printf remember-local-rules" }] }
          ]
        }
      })
    );

    const runner = new ProjectHookRunner(root, { configDir });
    const result = await runner.run("UserPromptSubmit", { prompt: "hello" });

    expect(result.blocked).toBe(false);
    expect(result.additionalContext).toBe("remember-local-rules");
  });

  it("reloads hooks after the project JSON changes", async () => {
    const root = await makeTempDir("mokun-hooks-");
    const configDir = await userConfigDir();
    const runner = new ProjectHookRunner(root, { configDir });
    const second = JSON.stringify({
      enabled: true,
      hooks: { Stop: [{ hooks: [{ type: "command", command: "printf second" }] }] }
    });

    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: { Stop: [{ hooks: [{ type: "command", command: "printf first" }] }] }
      })
    );
    runner.reload();
    expect((await runner.run("Stop", {})).additionalContext).toBe("first");

    // A disk edit outside the settings save is not consent.
    await writeFile(path.join(root, ".mokun", "hooks.json"), second);
    runner.reload();
    expect(runner.trustStatus().state).toBe("changed");
    expect((await runner.run("Stop", {})).additionalContext).toBeUndefined();

    saveTrustedProjectHooksJson(configDir, root, second);
    runner.reload();
    expect((await runner.run("Stop", {})).additionalContext).toBe("second");
  });

  it("ignores a repo-shipped trustedSkillHooks key and drops it on save", async () => {
    // Skill-hook consent lives in the user's config dir, never in this file.
    const root = await makeTempDir("mokun-hooks-");
    const hash = `sha256:${"a".repeat(64)}`;
    const saved = saveProjectHooksJson(
      root,
      JSON.stringify({ enabled: true, hooks: {}, trustedSkillHooks: { guard: hash } })
    );
    expect(saved).toEqual({ enabled: true, hooks: {} });
    expect(loadProjectHooks(root)).toEqual({ enabled: true, hooks: {} });
  });

  it("a hook that could not run at all is never silent, and does not block (exit 126/127)", async () => {
    const root = await makeTempDir("mokun-hooks-");
    const configDir = await userConfigDir();
    await writeFile(path.join(root, "not-exec.sh"), "#!/bin/sh\nexit 0\n");
    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: {
          PreToolUse: [
            {
              hooks: [
                { type: "command", command: "/no/such dir/check.sh" },
                { type: "command", command: "./not-exec.sh" }
              ]
            }
          ],
          PostToolUse: [{ hooks: [{ type: "command", command: "exit 1" }] }]
        }
      })
    );
    const runner = new ProjectHookRunner(root, { configDir });
    const pre = await runner.run("PreToolUse", { tool_name: "workspace_read", tool_input: {} });
    expect(pre.blocked).toBe(false);
    expect(pre.notRun).toHaveLength(2);
    expect(pre.notRun?.[0]).toContain("exit 127, command not found");
    expect(pre.notRun?.[1]).toContain("exit 126, not executable");
    expect(pre.systemMessage).toContain("command not found");

    // The tool result carries it — the model and the transcript both see it.
    const told: string[][] = [];
    const run = runner.createMiddleware((problems) => told.push(problems))(async () => "tool ok")!;
    const callOf = (id: string) => ({
      id,
      type: "function" as const,
      function: { name: "workspace_read", arguments: "{}" }
    });
    const output = await run(callOf("1"));
    // The user hears each problem once, however many calls meet it.
    await run(callOf("2"));
    expect(told).toHaveLength(1);
    expect(told[0]).toHaveLength(3);
    expect(output).toContain("tool ok");
    expect(output).toContain("[hook could not run — its check did not happen]");
    // A hook that exits non-zero (a crash looks the same as exit 1) did not
    // finish its check either: surfaced, still not blocking.
    expect(output.match(/^- .*exit (1|126|127)/gm)).toHaveLength(3);
    expect(output).toContain("exit 1");
  });

  it("what a hook says about an edit reaches the model, not the diff shown to the user", async () => {
    const root = await makeTempDir("mokun-hooks-");
    const configDir = await userConfigDir();
    const command = 'read -r input; echo "$input" > seen.json; echo "line 3: unused name"';
    saveTrustedProjectHooksJson(
      configDir,
      root,
      JSON.stringify({
        enabled: true,
        hooks: {
          PostToolUse: [
            {
              hooks: [
                { type: "command", command },
                { type: "command", command: "exit 1" }
              ]
            }
          ]
        }
      })
    );
    const result = attachUiDiff('{"success":true,"additions":1}', "@@ -1 +1,2 @@\n a\n+b");
    const run = new ProjectHookRunner(root, { configDir }).createMiddleware()(async () => result)!;
    const output = await run({
      id: "1",
      type: "function",
      function: { name: "workspace_replace", arguments: '{"path":"a.ts"}' }
    });
    const { clean, uiDiff } = extractUiDiff(output);
    expect(clean).toContain("line 3: unused name");
    expect(clean).toContain("[hook could not run");
    expect(uiDiff).toBe("@@ -1 +1,2 @@\n a\n+b");
    expect(await readFile(path.join(root, "seen.json"), "utf8")).not.toContain("UI_DIFF");
  });
});
