import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import {
  getShellManager,
  killAllShellTasks
} from "../../tools/definitions/handlers/shell/shell-task-manager.js";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import { createRecentPagesStore } from "../../tools/browser-pane/browser-pane-recent-pages.js";
import { BrowserPaneVisits } from "../../tools/browser-pane/browser-pane-visits.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleWorkbenchAction } from "./workbench-processor.js";

afterEach(() => killAllShellTasks());

function setup(options: { persist: boolean }) {
  const shellRoot = makeTempDirSync("launchpad-ipc-");
  writeFileSync(
    path.join(shellRoot, "package.json"),
    JSON.stringify({ scripts: { idle: 'node -e "setTimeout(() => {}, 20000)"' } })
  );
  const configDir = makeTempDirSync("launchpad-config-");
  const visits = new BrowserPaneVisits(
    options.persist ? createRecentPagesStore(configDir, shellRoot) : undefined
  );
  const deps = {
    store: new AgentStore({ sessionId: "chat-a" }),
    agentController: { workspaceRoot: shellRoot },
    getBrowserPane: () => ({ visits }) as unknown as BrowserPaneHost
  } as unknown as IpcServerDeps;
  const run = async (method: string, params: unknown, remote = false) => {
    const outcome = await handleWorkbenchAction(
      { deps, broadcastState: vi.fn(), remote },
      method,
      params
    );
    return outcome.handled ? outcome.result : undefined;
  };
  return { run, visits, shellRoot };
}

describe("browserPaneLaunchpad", () => {
  it("answers servers, scripts and recent pages in one call", async () => {
    const { run, visits } = setup({ persist: true });
    visits.note("https://docs.test/", "Docs");
    expect(await run("browserPaneLaunchpad", {})).toMatchObject({
      success: true,
      servers: [],
      scripts: [{ name: "idle", command: "npm run idle" }],
      recent: [{ url: "https://docs.test/", title: "Docs" }]
    });
  });
});

describe("browserPaneStartScript", () => {
  it("starts a named script for the chat and refuses a phone or an unknown name", async () => {
    const { run } = setup({ persist: true });
    expect(await run("browserPaneStartScript", { name: "idle" })).toMatchObject({
      success: true,
      command: "npm run idle"
    });
    expect(await run("browserPaneStartScript", { name: "nope" })).toMatchObject({ success: false });
    expect(await run("browserPaneStartScript", { name: "idle" }, true)).toMatchObject({
      success: false
    });
    expect(await run("browserPaneStartScript", {})).toMatchObject({ success: false });
  });
});

describe("browserPaneDevOrigins and browserPaneRestartTask", () => {
  function startServer(shellRoot: string, sessionId: string, port: number) {
    return getShellManager(shellRoot).start(
      `node -e 'console.log("Local: http://localhost:${port}/");setTimeout(()=>{},30000)'`,
      0,
      { owner: { orchestrator: {}, submit: {}, sessionId } }
    );
  }
  async function printed(shellRoot: string, id: string): Promise<void> {
    for (let i = 0; i < 100; i++) {
      if (getShellManager(shellRoot).get(id)?.output.includes("Local:")) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  it("answers this chat's announced origins and whether a link is one of them", async () => {
    const { run, shellRoot } = setup({ persist: false });
    const task = startServer(shellRoot, "chat-a", 5201);
    startServer(shellRoot, "chat-b", 5202);
    await printed(shellRoot, task.id);
    expect(await run("browserPaneDevOrigins", {})).toEqual({
      success: true,
      origins: ["http://localhost:5201"]
    });
    expect(await run("browserPaneDevOrigins", { url: "http://127.0.0.1:5201/cart" })).toMatchObject(
      {
        isDevOrigin: true
      }
    );
    expect(await run("browserPaneDevOrigins", { url: "http://localhost:5202/" })).toMatchObject({
      isDevOrigin: false
    });
    expect(await run("browserPaneDevOrigins", { url: "https://example.com/" })).toMatchObject({
      isDevOrigin: false
    });
  });

  it("restarts a task of the chat from this computer only", async () => {
    const { run, shellRoot } = setup({ persist: false });
    const task = startServer(shellRoot, "chat-a", 5203);
    await printed(shellRoot, task.id);
    expect(await run("browserPaneRestartTask", { taskId: task.id }, true)).toMatchObject({
      success: false
    });
    expect(getShellManager(shellRoot).get(task.id)?.status).toBe("running");
    expect(await run("browserPaneRestartTask", {})).toMatchObject({ success: false });
    expect(await run("browserPaneRestartTask", { taskId: task.id })).toMatchObject({
      success: true,
      command: task.command
    });
    expect(getShellManager(shellRoot).get(task.id)?.status).toBe("killed");
  });
});

describe("browserPaneRecentPages", () => {
  it("appends compare addresses as pane addresses and says whether they persist", async () => {
    const { run } = setup({ persist: true });
    const result = (await run("browserPaneRecentPages", {
      add: [
        { url: "localhost:5173/app?token=abc123", title: "Mockup" },
        { url: "https://shop.test/" },
        { url: "javascript:alert(1)" },
        { url: 7 }
      ]
    })) as { persisted: boolean; pages: Array<{ url: string; title: string }> };
    expect(result.persisted).toBe(true);
    expect(result.pages.map((page) => [page.url, page.title])).toEqual([
      ["https://shop.test/", ""],
      ["http://localhost:5173/app?token=redacted", "Mockup"]
    ]);
  });

  it("holds the addresses of an incognito chat in memory only", async () => {
    const { run } = setup({ persist: false });
    expect(
      await run("browserPaneRecentPages", { add: [{ url: "https://a.test/" }], limit: 5 })
    ).toMatchObject({ success: true, persisted: false, pages: [{ url: "https://a.test/" }] });
  });

  it("is not for a phone", async () => {
    const { run } = setup({ persist: true });
    expect(await run("browserPaneRecentPages", {}, true)).toMatchObject({ success: false });
  });
});
