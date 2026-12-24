import { describe, expect, it, vi } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import type { AttachmentPort } from "../../attachments/attachment-types.js";
import { collector, sessionWith } from "../../tools/browser-pane/browser-pane-devtools-fixture.js";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import { BrowserPaneUserTools } from "../../tools/browser-pane/browser-pane-user-tools.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleWorkbenchAction } from "./workbench-processor.js";

async function setup(options: { attachments: boolean }) {
  const { logs, consoleCall, request } = await collector();
  const session = sessionWith(logs, { url: "https://app.example.test/", title: "Demo" });
  const tools = new BrowserPaneUserTools({
    live: () => session,
    shownUrl: () => "https://app.example.test/"
  } as never);
  const admitted: unknown[] = [];
  const attachments = {
    admitReference: vi.fn(async (input: unknown) => {
      admitted.push(input);
      return { id: "att-1", label: "x", kind: "document", status: "ready" };
    })
  } as unknown as AttachmentPort;
  const deps = {
    store: new AgentStore({ sessionId: "chat-a" }),
    getBrowserPane: () => ({ tools }) as unknown as BrowserPaneHost,
    ...(options.attachments ? { attachments } : {})
  } as unknown as IpcServerDeps;
  const run = async (method: string, params: unknown) => {
    const outcome = await handleWorkbenchAction(
      { deps, broadcastState: vi.fn(), remote: false },
      method,
      params
    );
    return outcome.handled ? outcome.result : undefined;
  };
  return { run, admitted, consoleCall, request };
}

describe("browserPaneDevtools", () => {
  it("answers rows with success, then unchanged for its own cursor", async () => {
    const { run, consoleCall } = await setup({ attachments: true });
    consoleCall("error", "boom");
    const first = (await run("browserPaneDevtools", {})) as { cursor: string };
    expect(first).toMatchObject({
      success: true,
      console: { rows: [{ text: "boom", level: "error" }], counts: { error: 1 } }
    });
    expect(await run("browserPaneDevtools", { cursor: first.cursor })).toEqual({
      success: true,
      unchanged: true,
      tabId: "tab-1",
      cursor: first.cursor
    });
    expect(await run("browserPaneDevtools", { tabId: "nope" })).toEqual({
      success: false,
      error: "No open tab has this id."
    });
  });
});

describe("browserPanePick row", () => {
  it("admits a row as a picked reference chip", async () => {
    const { run, admitted, request } = await setup({ attachments: true });
    request("a", "https://api.example.test/x?token=SECRET", 500);
    const result = await run("browserPanePick", { action: "row", list: "network", seq: 1 });
    expect(result).toMatchObject({ success: true });
    expect(admitted).toHaveLength(1);
    expect(admitted[0]).toMatchObject({
      sessionId: "chat-a",
      reference: { kind: "browser_element", tag: "network", selector: "network#1" }
    });
    expect(JSON.stringify(admitted)).not.toContain("SECRET");
  });

  it("refuses without an attachment registry, for a missing row and for bad params", async () => {
    const open = await setup({ attachments: false });
    open.consoleCall("log", "x");
    expect(
      await open.run("browserPanePick", { action: "row", list: "console", seq: 1 })
    ).toMatchObject({
      success: false
    });
    const { run, admitted } = await setup({ attachments: true });
    expect(await run("browserPanePick", { action: "row", list: "console", seq: 5 })).toMatchObject({
      success: false
    });
    expect(await run("browserPanePick", { action: "row", list: "other", seq: 1 })).toMatchObject({
      success: false
    });
    expect(admitted).toHaveLength(0);
  });
});
