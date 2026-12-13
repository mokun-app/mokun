import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { getShellManager } from "../tools/definitions/handlers/shell/shell-task-manager.js";
import { backgroundTaskTitle, projectBackgroundTasks } from "./background-tasks-wire.js";

describe("backgroundTaskTitle", () => {
  it("keeps the program and drops arguments, paths and env prefixes", () => {
    expect(backgroundTaskTitle("npm run dev -- --token=abc")).toBe("npm");
    expect(backgroundTaskTitle("API_KEY=secret node server.js")).toBe("node");
    expect(backgroundTaskTitle("/Users/ada/bin/tool --flag /Users/ada/project")).toBe("tool");
    expect(backgroundTaskTitle('"/opt/tools/run" x')).toBe("run");
    expect(backgroundTaskTitle("   ")).toBe("command");
  });
});

describe("projectBackgroundTasks", () => {
  let root = "";
  afterEach(() => {
    if (root) getShellManager(root).killAll();
    root = "";
  });

  it("lists the model's background work without command lines or terminal tabs", () => {
    root = makeTempDirSync("bg-tasks-wire-");
    const manager = getShellManager(root);
    const task = manager.start("sleep 30 --secret=/Users/ada/private", 60_000, {
      origin: "start",
      pty: false
    });
    manager.start("sleep 30", 60_000, { origin: "inspector", pty: false });

    const rows = projectBackgroundTasks({ workspaceRoot: root });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: task.id, title: "sleep", status: "running" });
    expect(typeof rows[0]?.startedAtMs).toBe("number");
    expect(JSON.stringify(rows)).not.toMatch(/secret|Users/u);
  });
});
