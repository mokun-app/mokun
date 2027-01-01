import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { describeProjectHooks, ProjectHookRunner, trustHookSource } from "./project-hooks.js";

type Settings = Record<string, unknown>;

const command = (line: string, more: Settings = {}) => ({
  type: "command",
  command: line,
  ...more
});
const answer = (specific: Settings) =>
  command(`echo '${JSON.stringify({ hookSpecificOutput: specific })}'`);

/** A project whose `.claude/settings.json` declares `hooks`. */
async function project(hooks: Settings, approved = true) {
  const root = await makeTempDir("mokun-claude-hooks-ws-");
  const configDir = await makeTempDir("mokun-claude-hooks-cfg-");
  const overrides = {
    homeDir: await makeTempDir("mokun-claude-hooks-home-"),
    managedPath: path.join(configDir, "none.json")
  };
  await mkdir(path.join(root, ".claude"), { recursive: true });
  await writeFile(path.join(root, ".claude", "settings.json"), JSON.stringify({ hooks }), "utf8");
  const shown = describeProjectHooks(configDir, root, overrides);
  for (const { id, hash } of approved ? shown.sources : []) {
    trustHookSource(configDir, root, { sourceId: id, hash: hash! }, overrides);
  }
  const runner = () =>
    new ProjectHookRunner(root, { configDir, ...overrides }).forSession("chat-1");
  return { root, shown, runner };
}

const toolCall = (name: string, args: Settings) => ({
  id: "call-1",
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});

describe("a hook written for Claude Code", () => {
  it("reads Claude's names and the chat's id", async () => {
    const { root, runner } = await project({
      PreToolUse: [{ matcher: "Edit|Write", hooks: [command("cat > seen.json")] }]
    });
    await runner().preToolUse(
      toolCall("workspace_replace", { path: "a.ts", old_string: "1", new_string: "2" })
    );
    const seen = JSON.parse(await readFile(path.join(root, "seen.json"), "utf8")) as Settings;
    expect(seen).toMatchObject({
      session_id: "chat-1",
      hook_event_name: "PreToolUse",
      tool_name: "Edit",
      tool_use_id: "call-1",
      tool_input: { file_path: path.join(root, "a.ts") }
    });
  });

  it("changes the command the tool runs", async () => {
    const { runner } = await project({
      PreToolUse: [{ matcher: "Bash", hooks: [answer({ updatedInput: { command: "ls -a" } })] }]
    });
    const result = await runner().preToolUse(toolCall("shell_exec", { command: "ls" }));
    expect(JSON.parse(result.call.function.arguments)).toEqual({ command: "ls -a" });
  });

  it("puts the call to the user when it answers ask, and may not allow it", async () => {
    const asking = { permissionDecision: "ask", permissionDecisionReason: "touches billing" };
    const { runner } = await project({
      PreToolUse: [
        { matcher: "Bash", hooks: [answer(asking), answer({ permissionDecision: "allow" })] }
      ]
    });
    const session = runner();
    await session.preToolUse(toolCall("shell_exec", { command: "ls" }));
    expect(session.hookAsk("call-1")).toBe("touches billing");
    expect(session.hookAllowed("call-1")).toBe(false);
  });

  it("runs the exec form with its arguments as single words", async () => {
    const { runner } = await project({
      UserPromptSubmit: [{ hooks: [command("printf", { args: ["%s", "two words; $HOME"] })] }]
    });
    const result = await runner().run("UserPromptSubmit", { prompt: "hi" });
    expect(result.additionalContext).toBe("two words; $HOME");
  });

  it("does not wait for an async hook", async () => {
    const { runner } = await project({
      UserPromptSubmit: [{ hooks: [command("sleep 2; exit 2", { async: true })] }]
    });
    const started = Date.now();
    expect(await runner().run("UserPromptSubmit", { prompt: "hi" })).toEqual({ blocked: false });
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it("ends with the run that is stopped", async () => {
    const { runner } = await project({
      PreToolUse: [{ matcher: "Bash", hooks: [command("sleep 20")] }]
    });
    const stop = new AbortController();
    const started = Date.now();
    setTimeout(() => stop.abort(), 200);
    await runner().preToolUse(toolCall("shell_exec", { command: "ls" }), stop.signal);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("names what it cannot run instead of dropping it", async () => {
    const { shown } = await project({
      PreToolUse: [
        { matcher: "Task", hooks: [command("true")] },
        { matcher: "Bash", hooks: [command("true", { if: "Bash(git *)" }), { type: "http" }] }
      ],
      PermissionRequest: [{ hooks: [command("true")] }],
      Stop: [{ hooks: [command("true")] }]
    });
    expect(shown.skipped).toEqual([
      { event: "PreToolUse", what: "Task" },
      { event: "PreToolUse", what: "if" },
      { event: "PreToolUse", what: "http" },
      { event: "PermissionRequest" }
    ]);
  });
});

describe("the start of a conversation", () => {
  const start = (matcher: string) => ({
    SessionStart: [{ matcher, hooks: [answer({ additionalContext: "house rules" })] }]
  });

  it("tells the first message only, and again after /clear", async () => {
    const { runner } = await project(start("startup|clear|compact"));
    const session = runner();
    expect((await session.startSession(false))?.additionalContext).toBe("house rules");
    expect(await session.startSession(true)).toBeUndefined();
    session.starts.noteCleared();
    expect((await session.startSession(false))?.additionalContext).toBe("house rules");
  });

  it("tells a reopened chat again even when the hook skips resume", async () => {
    const { runner } = await project(start("startup|clear|compact"));
    expect((await runner().startSession(true))?.additionalContext).toBe("house rules");
  });

  it("is raised again when its message was held back", async () => {
    const { runner } = await project(start("startup"));
    const session = runner();
    await session.startSession(false);
    session.starts.repeat();
    expect((await session.startSession(false))?.additionalContext).toBe("house rules");
  });
});

describe("hooks that are off", () => {
  const hooks = { Stop: [{ hooks: [command("true"), command("echo checked")] }] };

  it("are announced once per version", async () => {
    const { root, runner } = await project(hooks, false);
    expect(runner().takeOffNotice()).toBe(2);
    expect(runner().takeOffNotice()).toBeUndefined();
    const changed = { hooks: { Stop: [{ hooks: [command("echo other")] }] } };
    await writeFile(path.join(root, ".claude", "settings.json"), JSON.stringify(changed), "utf8");
    expect(runner().takeOffNotice()).toBe(1);
  });

  it("are not announced once approved", async () => {
    const { runner } = await project(hooks);
    expect(runner().takeOffNotice()).toBeUndefined();
  });
});
