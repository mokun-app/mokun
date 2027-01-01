import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { getShellManager, killAllShellTasks } from "../../shell/shell-task-registry.js";
import { buildLaunchpad, startProjectScript } from "./browser-pane-launchpad.js";
import { BrowserPaneVisits } from "../../browser-pane/browser-pane-visits.js";

function project(scripts: Record<string, string>): string {
  const root = makeTempDirSync("launchpad-");
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "demo", scripts }));
  return root;
}

afterEach(() => killAllShellTasks());

describe("launchpad", () => {
  it("lists scripts and recent pages without servers", () => {
    const shellRoot = project({ dev: "vite", docs: "serve -p 4000" });
    const visits = new BrowserPaneVisits();
    visits.note("https://a.test/", "A");
    const launchpad = buildLaunchpad({ shellRoot, sessionId: "s1" }, visits);
    expect(launchpad.servers).toEqual([]);
    expect(launchpad.scripts.map((script) => [script.name, script.port])).toEqual([
      ["dev", undefined],
      ["docs", 4000]
    ]);
    expect(launchpad.recent.map((page) => page.url)).toEqual(["https://a.test/"]);
  });

  it("starts a script as a task of the chat, once, from its name only", async () => {
    const shellRoot = project({ idle: 'node -e "setTimeout(() => {}, 20000)"' });
    const scope = { shellRoot, sessionId: "chat-1" };
    const started = await startProjectScript(scope, "idle");
    expect(started).toMatchObject({ success: true, command: "npm run idle" });
    if (!started.success) return;
    const task = getShellManager(shellRoot).get(started.taskId);
    expect(task).toMatchObject({ status: "running", origin: "start" });
    expect(task?.owner?.sessionId).toBe("chat-1");

    const again = await startProjectScript(scope, "idle");
    expect(again).toMatchObject({ success: true, taskId: started.taskId, alreadyRunning: true });
    const launchpad = buildLaunchpad(scope, new BrowserPaneVisits());
    expect(launchpad.scripts[0]).toMatchObject({ name: "idle", taskId: started.taskId });
    expect(
      buildLaunchpad({ ...scope, sessionId: "chat-2" }, new BrowserPaneVisits()).scripts[0]
    ).not.toHaveProperty("taskId");
  });

  it("says why a script ended right away", async () => {
    const shellRoot = project({
      taken: "node serve.js",
      quiet: 'node -e "process.exit(3)"',
      build: 'node -e "0"'
    });
    writeFileSync(
      path.join(shellRoot, "serve.js"),
      'const net = require("node:net");\n' +
        'const first = net.createServer().listen(0, "127.0.0.1", () =>\n' +
        '  net.createServer().listen(first.address().port, "127.0.0.1"));\n'
    );
    const scope = { shellRoot, sessionId: "chat-1" };
    const [taken, quiet, build] = await Promise.all(
      ["taken", "quiet", "build"].map((name) => startProjectScript(scope, name))
    );
    expect(taken).toMatchObject({
      success: false,
      error: expect.stringMatching(/^npm run taken: .*EADDRINUSE.*127\.0\.0\.1:\d+$/)
    });
    expect(quiet).toEqual({ success: false, error: "npm run quiet ended right away." });
    expect(build).toMatchObject({ success: true });
  });

  it("refuses a name the project does not have", async () => {
    const shellRoot = project({ dev: "vite" });
    expect(await startProjectScript({ shellRoot, sessionId: "s" }, "rm -rf /")).toMatchObject({
      success: false
    });
  });
});
