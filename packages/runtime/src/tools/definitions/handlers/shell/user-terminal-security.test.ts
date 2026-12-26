import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import {
  IPC_COMPANION_METHODS,
  assertIpcMethodAuthorized
} from "../../../../ipc/method-risk-map.js";
import { startInspectorShellTask } from "../../../../ipc/inspector-shell-tasks.js";
import { buildUserToolEnv } from "../../../../platform/user-tool-env.js";
import { handleShellTool } from "../shell-tool-handlers.js";
import { resolveInteractiveShell } from "../../../shell/interactive-shell.js";
import { isPtyAvailable } from "../../../shell/shell-pty.js";
import { getShellManager } from "../../../shell/shell-task-registry.js";
import { handleReadTerminalTool } from "./user-terminal-read.js";

const SHELL_LANE_METHODS = [
  "startInspectorShellTask",
  "readInspectorShellTask",
  "writeInspectorShellTask",
  "resizeInspectorShellTask",
  "killInspectorShellTask",
  "listInspectorShellTasks"
];

let root = "";

afterEach(() => {
  if (root) getShellManager(root).killAll();
  root = "";
});

async function pause(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("the model reads the user's terminal and never drives it", () => {
  it("shell_task can neither see, read, wait on, type into nor kill an interactive shell", async () => {
    if (!isPtyAvailable()) return;
    root = await makeTempDir("terminal-security-");
    const { taskId } = startInspectorShellTask(root);
    const id = taskId!;
    const marker = path.join(root, "typed-by-model");
    await pause(500);

    const list = JSON.parse((await handleShellTool("shell_task", root, { action: "list" }))!);
    expect(list.tasks.map((task: { task_id: string }) => task.task_id)).not.toContain(id);

    for (const args of [
      { action: "read", task_id: id },
      { action: "wait", task_id: id, timeout_ms: 300 },
      { action: "stdin", task_id: id, input: `touch ${marker}` },
      { action: "kill", task_id: id }
    ]) {
      const result = JSON.parse((await handleShellTool("shell_task", root, args))!);
      expect(result, args.action).toMatchObject({ success: false });
      expect(JSON.stringify(result)).toMatch(/not found/);
    }
    await pause(500);
    expect(existsSync(marker)).toBe(false);
    expect(getShellManager(root).get(id)?.status).toBe("running");

    // The one thing the model may do: read what the user sees.
    const read = JSON.parse(handleReadTerminalTool([root], {}));
    expect(read.terminals.map((terminal: { taskId: string }) => terminal.taskId)).toEqual([id]);
  }, 20_000);

  it("keeps the shell lane local: companion clients are refused every method of it", () => {
    for (const method of SHELL_LANE_METHODS) {
      expect(IPC_COMPANION_METHODS.has(method), method).toBe(false);
      expect(() => assertIpcMethodAuthorized(method, "companion", { taskId: "x" }), method).toThrow(
        /not allowed for companion/
      );
      expect(
        () => assertIpcMethodAuthorized(method, "local", { taskId: "x" }),
        method
      ).not.toThrow();
    }
  });

  it("mokun mcp never calls the terminal lane", () => {
    const dir = path.resolve(import.meta.dirname, "../../../../mokun-mcp-server");
    const called = new Set<string>();
    for (const file of readdirSync(dir).filter(
      (name) => /\.ts$/.test(name) && !/\.test\./.test(name)
    )) {
      const source = ts.createSourceFile(
        file,
        readFileSync(path.join(dir, file), "utf8"),
        ts.ScriptTarget.Latest,
        true
      );
      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === "action"
        ) {
          const first = node.arguments[0];
          if (first && ts.isStringLiteralLike(first)) called.add(first.text);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect([...called].length).toBeGreaterThan(0);
    for (const method of SHELL_LANE_METHODS) expect(called.has(method), method).toBe(false);
  });
});

describe("the user's shell environment", () => {
  it("carries Mokun's IPC and provider credentials nowhere", () => {
    const secrets = {
      MOKUN_COMPANION_TOKEN: "companion-secret-value",
      MOKUN_API_KEY: "mokun-api-key-value",
      OPENAI_API_KEY: "sk-test-openai-value",
      ANTHROPIC_API_KEY: "sk-test-anthropic-value",
      ANTHROPIC_AUTH_TOKEN: "anthropic-auth-value"
    };
    const previous = Object.fromEntries(Object.keys(secrets).map((key) => [key, process.env[key]]));
    Object.assign(process.env, secrets);
    try {
      const plan = resolveInteractiveShell(
        "linux",
        buildUserToolEnv({ GH_TOKEN: "gh-user-token" })
      );
      for (const key of Object.keys(secrets)) expect(plan.env[key], key).toBeUndefined();
      // Deploy / git tokens stay: `git push` and `npm publish` need them.
      expect(plan.env.GH_TOKEN).toBe("gh-user-token");
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("is a terminal: TERM, truecolor, UTF-8, login shell, no sandbox wrapper", () => {
    const darwin = resolveInteractiveShell("darwin", { SHELL: "/bin/sh", PATH: "/usr/bin" });
    expect(darwin.file).toBe("/bin/sh");
    expect(darwin.args).toEqual(["-l"]);
    expect(darwin.env).toMatchObject({
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      LANG: "en_US.UTF-8"
    });
    const linux = resolveInteractiveShell("linux", {
      SHELL: "/no/such/shell",
      LANG: "de_DE.UTF-8"
    });
    expect(linux.file).not.toBe("/no/such/shell");
    expect(linux.env.LANG).toBe("de_DE.UTF-8");
    expect(resolveInteractiveShell("linux", { LANG: "C", LC_ALL: "C" }).env).toMatchObject({
      LANG: "C.UTF-8"
    });
    expect(resolveInteractiveShell("linux", { LC_ALL: "C" }).env.LC_ALL).toBeUndefined();
  });

  it("starts the shell without the agent sandbox", async () => {
    if (!isPtyAvailable()) return;
    root = await makeTempDir("terminal-env-");
    const task = getShellManager(root).start("", 0, { origin: "inspector", interactive: true });
    expect(task.containment).toBeUndefined();
    expect(task.networkNote).toBeUndefined();
  });
});
