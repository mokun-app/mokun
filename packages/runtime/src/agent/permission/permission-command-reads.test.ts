import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApprovalMode } from "../../permissions/approval-mode.js";
import type { PermissionResolution } from "../../permissions/permission-resolution.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { createSessionShellGrants } from "../../permissions/session-shell-grants.js";
import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { wideningOfCall } from "../../tools/approval/one-run-widening.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import type { PermissionAskPrompt } from "./permission-ask-types.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

afterEach(() => vi.restoreAllMocks());

const yes: PermissionResolution = { allowed: true };
const no: PermissionResolution = { allowed: false, code: "user_denied" };

function chat(
  answers: PermissionResolution[],
  options: { mode?: ApprovalMode; open?: string } = {}
) {
  const home = canonicalizeSandboxPath(makeTempDirSync("command-reads-home-"));
  vi.spyOn(os, "homedir").mockReturnValue(home);
  const project = path.join(home, "work", "app");
  const notes = path.join(home, "Documents", "Trip Notes");
  mkdirSync(project, { recursive: true });
  mkdirSync(notes, { recursive: true });
  writeFileSync(path.join(notes, "plan.txt"), "x");
  mkdirSync(path.join(home, "work", "other"));
  const prompts: PermissionAskPrompt[] = [];
  const remembered: string[] = [];
  const opened: Array<readonly string[]> = [];
  const grants = createSessionShellGrants();
  const run = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    {
      ask: (async (_call: unknown, _reason: string, _life: unknown, context: unknown) => {
        prompts.push((context as { prompt: PermissionAskPrompt }).prompt);
        return answers.shift() ?? yes;
      }) as never
    },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    (event) => remembered.push(`${event.access}:${event.pathPrefix}`),
    project,
    undefined,
    undefined,
    () => ({
      osSandboxActive: true,
      shellAutoApprove: true,
      allowedCommands: ["cat"],
      approvalMode: options.mode ?? "ask"
    }),
    undefined,
    undefined,
    undefined,
    () => (options.open ? [path.join(home, options.open)] : []),
    undefined,
    grants
  )(async () => {
    opened.push(wideningOfCall(grants)?.openedReads?.() ?? []);
    return "ran";
  })!;
  const shell = (command: string, more: { escalate?: boolean } = {}) =>
    run({
      id: `c${prompts.length}-${opened.length}`,
      type: "function",
      function: { name: "shell_exec", arguments: JSON.stringify({ command, ...more }) }
    });
  return { home, notes, prompts, remembered, opened, shell };
}

describe.skipIf(process.platform === "win32")("a command that names a folder of the user", () => {
  it("asks once, and a plain yes opens the path for that run alone", async () => {
    const { notes, prompts, opened, shell } = chat([yes, yes]);
    expect(await shell(`cat "${notes}/plan.txt"`)).toBe("ran");
    expect(opened).toEqual([[path.join(notes, "plan.txt")]]);
    expect(prompts[0]).toMatchObject({ rememberPathPrefix: notes, suggestedPrefixes: [] });
    expect(prompts[0]?.displayReason).toContain("plan.txt");
    await shell("ls");
    expect(opened[1]).toEqual([]);
    await shell(`cat "${notes}/plan.txt"`);
    expect(prompts).toHaveLength(2);
  });

  it("opens the packages a project link leads to, and holds a no for them", async () => {
    const link = (home: string) => {
      const installed = path.join(home, "work", "other", "node_modules");
      mkdirSync(path.join(installed, "runner"), { recursive: true });
      writeFileSync(path.join(installed, "runner", "cli.mjs"), "x");
      const bin = path.join(home, "work", "app", "node_modules", ".bin");
      mkdirSync(bin, { recursive: true });
      symlinkSync(path.join(installed, "runner", "cli.mjs"), path.join(bin, "runner"));
      return installed;
    };
    const allowed = chat([yes]);
    const installed = link(allowed.home);
    expect(await allowed.shell("node_modules/.bin/runner run")).toBe("ran");
    expect(allowed.opened).toEqual([[installed]]);
    expect(allowed.prompts[0]).toMatchObject({ rememberPathPrefix: installed });
    expect(allowed.prompts[0]?.displayReason).toContain(installed);

    const refused = chat([no]);
    link(refused.home);
    await refused.shell("node_modules/.bin/runner run");
    expect(await refused.shell("node_modules/.bin/runner list")).toContain("[BLOCKED:");
    expect(refused.prompts).toHaveLength(1);
    expect(refused.opened).toEqual([]);
  });

  it.each(["rm ../other/old.txt", "echo x > ../other/new.txt", "mv ../other/a.txt b.txt"])(
    "asks about leaving the sandbox, not about reading, for %s",
    async (command) => {
      const { home, prompts, shell } = chat([no]);
      writeFileSync(path.join(home, "work", "other", "old.txt"), "x");
      writeFileSync(path.join(home, "work", "other", "a.txt"), "x");
      const answer = await shell(command, { escalate: true });
      expect(prompts).toHaveLength(1);
      expect(prompts[0]?.rememberPathPrefix).toBeUndefined();
      expect(prompts[0]?.command).toBe(command);
      expect(answer).toContain("The user was asked about this call and said no");
      expect(answer).not.toContain("outside_workspace");
    }
  );

  it("still opens only the reading for an escalated command that changes nothing there", async () => {
    const { notes, prompts, opened, shell } = chat([yes]);
    await shell(`cp "${notes}/plan.txt" plan.txt`, { escalate: true });
    expect(prompts[0]).toMatchObject({ rememberPathPrefix: notes });
    expect(opened).toEqual([[path.join(notes, "plan.txt")]]);
  });

  it("remembers the folder for reads only", async () => {
    const { notes, remembered, shell } = chat([]);
    const {
      shell: again,
      remembered: kept,
      notes: folder
    } = chat([{ allowed: true, rememberPathPrefix: "/kept" }]);
    await again(`cat "${folder}/plan.txt"`);
    expect(kept).toEqual(["read:/kept"]);
    await shell(`ls "${notes}"`);
    expect(remembered).toEqual([]);
  });

  it("does not run after a no, and closes the path for the chat", async () => {
    const { notes, prompts, opened, shell } = chat([no]);
    expect(await shell(`cat "${notes}/plan.txt"`)).toContain("[BLOCKED: outside_workspace]");
    expect(await shell(`head "${notes}/plan.txt"`)).toContain("[BLOCKED: refused_read]");
    expect(prompts).toHaveLength(1);
    expect(opened).toEqual([]);
  });

  it.each([
    ["an escaped space", "cat ~/Documents/Trip\\ Notes/plan.txt"],
    ["a folder it moves into", "cd ~/Documents && ls"],
    ["a relative path", "ls ../other"],
    ["a glob", "cat $HOME/Documents/*.txt"],
    ["a script's text", "python3 -c 'open(\"HOME/Documents\")'"]
  ])("sees %s", async (_what, command) => {
    const { home, prompts, shell } = chat([]);
    await shell(command.replace("HOME/D", `${home}/D`).replace(`$${home}`, "$HOME"));
    expect(prompts).toHaveLength(1);
  });

  it.each([
    ["the project", "ls . src/../ && cat ~/work/app/readme.md"],
    ["system folders", "ls /usr/bin /etc"],
    ["a path that does not exist", "ls ~/Documents/none"],
    ["a sentence about a path", 'echo "see ~/Documents for more"']
  ])("does not ask about %s", async (_what, command) => {
    const { prompts, shell } = chat([]);
    expect(await shell(command)).toBe("ran");
    expect(prompts).toEqual([]);
  });

  it("does not ask about a folder that is already open to the chat", async () => {
    const { notes, prompts, shell } = chat([], { open: "Documents" });
    await shell(`cat "${notes}/plan.txt"`);
    expect(prompts).toEqual([]);
  });

  it("opens the path without a question where the mode answers outside reads", async () => {
    const { notes, prompts, opened, shell } = chat([], { mode: "full-auto" });
    await shell(`cat "${notes}/plan.txt"`);
    expect(prompts).toEqual([]);
    expect(opened).toEqual([[path.join(notes, "plan.txt")]]);
  });
});
