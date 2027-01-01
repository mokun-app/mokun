import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { getShellManager, killAllShellTasks } from "../tools/shell/shell-task-registry.js";
import type { ShellTask } from "../tools/shell/shell-task-types.js";
import { activityBody } from "./health-route.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

const chat = (sessionId: string, generating: boolean) => ({
  getState: () => ({ sessionId, generating, generationPhase: generating ? "streaming" : "idle" })
});

const deps = {
  store: chat("a", false),
  liveSessionStores: () => [chat("a", false), chat("b", true)],
  listSessions: () => [
    { id: "a", title: "Resting chat" },
    { id: "b", title: "Count the\nbikes" }
  ],
  localLibrary: {
    status: () => ({
      downloads: [
        { name: "Finch 4B", phase: "running" },
        { name: "Wren 2B", phase: "paused" }
      ]
    })
  }
} as unknown as IpcServerDeps;

function terminal(foreground: string): void {
  const root = makeTempDirSync("running-work-");
  const task = {
    id: `t-${foreground}`,
    command: "zsh",
    cwd: root,
    pid: 0,
    startedAt: 1,
    status: "running",
    interactive: true,
    backgrounded: false,
    origin: "inspector",
    transport: "pty",
    output: "",
    pty: { pid: 0, foreground: () => foreground, kill: () => {} }
  } as unknown as ShellTask;
  const manager = getShellManager(root);
  manager.list = () => [task];
}

afterEach(() => {
  killAllShellTasks();
});

describe("what a quit ends", () => {
  it("names the busy chat, the terminal's program and the running download", () => {
    terminal("zsh");
    terminal("vim");
    expect(activityBody(deps, "local").running).toEqual([
      { kind: "chat", name: "Count the bikes" },
      { kind: "terminal", name: "vim" },
      { kind: "download", name: "Finch 4B" }
    ]);
  });

  it("names a background command without its secrets, not one a chat waits for", async () => {
    const root = makeTempDirSync("running-work-");
    const invented = "ab12".repeat(4);
    const task = (id: string, command: string, backgrounded: boolean) =>
      ({ id, command, cwd: root, backgrounded, startedAt: 1, status: "running" }) as ShellTask;
    getShellManager(root).list = () => [
      task("1", `API_TOKEN=${invented} npm run dev`, true),
      task("2", "npm test", false)
    ];
    const rows = activityBody(deps, "local").running as Array<{ kind: string; name: string }>;
    const commands = rows.filter(({ kind }) => kind === "command");
    expect(commands).toHaveLength(1);
    expect(commands[0]!.name).toContain("npm run dev");
    expect(commands[0]!.name).not.toContain(invented);
  });

  it("gives a phone no names", () => {
    expect(activityBody(deps, "companion")).not.toHaveProperty("running");
  });
});
