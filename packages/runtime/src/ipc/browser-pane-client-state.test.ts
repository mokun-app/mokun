import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { AgentStore } from "../agent/store/agent-store.js";
import {
  getShellManager,
  killAllShellTasks
} from "../tools/definitions/handlers/shell/shell-task-manager.js";
import type { BrowserPaneHost } from "../tools/browser-pane/browser-pane-host.js";
import type { BrowserPaneState } from "../tools/browser-pane/browser-pane-types.js";
import { BrowserPaneBaselines, baselineKey } from "../tools/browser-pane/browser-pane-baselines.js";
import type { RawPageCapture } from "../design/design-website-page-script.js";
import { browserPaneClientState } from "./browser-pane-client-state.js";

afterEach(() => killAllShellTasks());

function paneWith(loadError: BrowserPaneState["loadError"]): BrowserPaneHost {
  const state = { url: "", title: "", loadError } as BrowserPaneState;
  return { state: () => state } as unknown as BrowserPaneHost;
}

async function exited(root: string, id: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (getShellManager(root).get(id)?.status !== "running") return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("browser pane client state", () => {
  it("ties a load error on a dev origin of this chat to the task that served it", async () => {
    const root = makeTempDirSync("client-state-");
    const deps = {
      store: new AgentStore({ sessionId: "chat-a" }),
      agentController: { workspaceRoot: root }
    };
    const task = getShellManager(root).start(
      `node -e 'console.log("Local: http://localhost:5210/");console.error("EADDRINUSE");process.exit(1)'`,
      0,
      { owner: { orchestrator: {}, submit: {}, sessionId: "chat-a" } }
    );
    await exited(root, task.id);
    const failed = {
      url: "http://localhost:5210/",
      message: "refused",
      code: "ERR_CONNECTION_REFUSED"
    };
    const state = browserPaneClientState(deps, paneWith(failed));
    expect(state?.loadError).toMatchObject({
      code: "ERR_CONNECTION_REFUSED",
      task: { taskId: task.id, status: "exited", exitCode: 1 }
    });
    expect(state?.loadError?.task?.log).toContain("EADDRINUSE");
    const elsewhere = browserPaneClientState(
      deps,
      paneWith({ ...failed, url: "https://nope.test/" })
    );
    expect(elsewhere?.loadError).toEqual({ ...failed, url: "https://nope.test/" });
  });

  it("passes a healthy pane and a missing one through", () => {
    const deps = {
      store: new AgentStore({ sessionId: "chat-a" }),
      agentController: { workspaceRoot: "/nowhere" }
    };
    expect(browserPaneClientState(deps, undefined)).toBeNull();
    const healthy = paneWith(undefined);
    expect(browserPaneClientState(deps, healthy)).toBe(healthy.state());
  });

  it("offers the before of the active page at the device it is shown as", () => {
    const root = makeTempDirSync("client-state-");
    const deps = {
      store: new AgentStore({ sessionId: "chat-a" }),
      agentController: { workspaceRoot: root }
    };
    const url = "http://localhost:5173/orders";
    new BrowserPaneBaselines(root, "chat-a").save({
      key: baselineKey(url, "desktop")!,
      url,
      title: "Orders",
      device: "desktop",
      viewport: { width: 1280, height: 800 },
      style: {} as RawPageCapture,
      png: Buffer.from("png"),
      at: 99
    });
    const pane = (state: Partial<BrowserPaneState>) =>
      ({ state: () => ({ url, title: "", ...state }) }) as unknown as BrowserPaneHost;
    expect(browserPaneClientState(deps, pane({}))?.baseline).toEqual({
      at: 99,
      device: "desktop"
    });
    expect(
      browserPaneClientState(deps, pane({ emulation: { device: "mobile" } }))?.baseline
    ).toBeUndefined();
    expect(
      browserPaneClientState(deps, pane({ url: "http://localhost:5173/cart" }))?.baseline
    ).toBeUndefined();
    expect(browserPaneClientState(deps, pane({ url: "about:blank" }))?.baseline).toBeUndefined();
  });
});
