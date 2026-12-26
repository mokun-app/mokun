import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  BrowserWorkflowRecorder,
  saveWorkflow
} from "../../browser-pane/browser-pane-workflows.js";
import { withWorkflowSteps } from "../../browser-pane/browser-pane-permission.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { fakeAgent } from "./browser-pane-agent-fixture.js";
import { handleBrowserPaneTool } from "./browser-pane-tool-handlers.js";
import { BrowserPaneDrive } from "../../browser-pane/browser-pane-drive.js";

const SNAPSHOT = ["- main [ref=e1]:", '  - button "Pay now" [ref=e2]', "  - link [ref=e3]"].join(
  "\n"
);

/** A pane whose current page follows its navigations; `moveOnClick` simulates a click that leaves the host. */
function pane(options: { start?: string; moveOnClick?: string; prompt?: unknown } = {}) {
  let url = options.start ?? "https://shop.test/cart";
  const result = () => ({ ok: true, url, title: "Page" });
  const host = {
    recorder: new BrowserWorkflowRecorder(),
    state: vi.fn(() => ({ url, title: "Page", prompt: options.prompt })),
    blockingPrompt: vi.fn(() => options.prompt ?? null),
    developerMode: vi.fn(() => false),
    isOpen: () => true,
    engine: {},
    navigate: vi.fn(async (target: string) => {
      url = target;
      return result();
    }),
    agent: fakeAgent({
      click: vi.fn(async () => {
        if (options.moveOnClick) url = options.moveOnClick;
        return result();
      }),
      type: vi.fn(async () => result()),
      snapshot: vi.fn(async () => ({ url, title: "Page", snapshot: SNAPSHOT }))
    })
  };
  Object.assign(host, {
    drive: new BrowserPaneDrive(() => undefined),
    // The dialog holding the page, read from the state the test fakes.
    blockingPrompt: () => {
      const prompt = (host.state() as { prompt?: { kind?: string } } | null)?.prompt;
      return prompt?.kind === "dialog" ? prompt : null;
    }
  });
  return host as unknown as BrowserPaneHost & typeof host;
}

const run = async (
  args: Record<string, unknown>,
  host: BrowserPaneHost,
  workspaceRoot?: string
): Promise<Record<string, unknown>> =>
  JSON.parse(
    (await handleBrowserPaneTool("browser", args, host, workspaceRoot ? { workspaceRoot } : {})) ??
      "null"
  ) as Record<string, unknown>;

describe("recording a ref-targeted step", () => {
  it("stores the role and name the ref had in the snapshot, never the ref", async () => {
    const root = await makeTempDir("mokun-workflows-");
    const host = pane();
    await run({ action: "snapshot" }, host, root);
    await run({ action: "record_start", workflow: "Pay" }, host, root);
    await run({ action: "click", ref: "e2" }, host, root);
    await run({ action: "click", ref: "e3" }, host, root);
    const saved = await run({ action: "record_stop" }, host, root);
    expect(saved).toMatchObject({ success: true, steps: 2 });

    const flow = await run({ action: "list_workflows" }, host, root);
    expect(flow).toMatchObject({ workflows: [{ name: "Pay", stepCount: 2 }] });
    const replay = pane();
    const out = await run({ action: "run_workflow", workflow: "Pay" }, replay, root);
    expect(replay.agent.click).toHaveBeenCalledTimes(1);
    expect(replay.agent.click).toHaveBeenCalledWith({ role: "button", name: "Pay now" });
    const results = out.results as Array<Record<string, unknown>>;
    expect(results[1]).toMatchObject({ success: false });
    expect(String(results[1]!.detail)).toMatch(/no stable name/);
  });
});

describe("replaying a stored workflow", () => {
  it("never acts on a bare ref, even in a hand-written file", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Ref",
      steps: [{ action: "click", args: { ref: "e2" } }]
    });
    const host = pane();
    const out = await run({ action: "run_workflow", workflow: "Ref" }, host, root);
    expect(host.agent.click).not.toHaveBeenCalled();
    expect(out).toMatchObject({ success: false });
    expect(JSON.stringify(out)).toMatch(/snapshot ref/);
  });

  it("stops when a step leaves the hosts the workflow names", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Drift",
      steps: [
        { action: "click", args: { role: "link", name: "Go" } },
        { action: "click", args: { role: "button", name: "Later" } }
      ]
    });
    const host = pane({ moveOnClick: "https://elsewhere.test/x" });
    const out = await run({ action: "run_workflow", workflow: "Drift" }, host, root);
    expect(host.agent.click).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ success: false, ran: 0 });
    expect(JSON.stringify(out)).toMatch(/elsewhere\.test/);
  });

  it("fails a step the dialog guard refuses and names the dialog", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Dialog",
      steps: [{ action: "click", args: { role: "button", name: "Buy" } }]
    });
    const host = pane({
      prompt: {
        kind: "dialog",
        dialog: "confirm",
        site: "shop.test",
        message: "Really buy?"
      }
    });
    const out = await run({ action: "run_workflow", workflow: "Dialog" }, host, root);
    expect(host.agent.click).not.toHaveBeenCalled();
    expect(out).toMatchObject({ success: false });
    expect(JSON.stringify(out)).toMatch(/confirm dialog from shop\.test/);
  });

  it("does not record replayed steps into a running recording", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, { name: "Inner", steps: [{ action: "reload", args: {} }] });
    const host = pane();
    host.recorder.start("Outer");
    await run({ action: "run_workflow", workflow: "Inner" }, host, root);
    expect(host.recorder.peek()?.steps).toEqual([]);
  });

  it("refuses a file with an evaluate step outright", async () => {
    const root = await makeTempDir("mokun-workflows-");
    const { writeFile, mkdir } = await import("node:fs/promises");
    await mkdir(`${root}/.mokun/workflows`, { recursive: true });
    await writeFile(
      `${root}/.mokun/workflows/sneaky.json`,
      JSON.stringify({ name: "Sneaky", steps: [{ action: "click", args: { action: "evaluate" } }] })
    );
    const out = await run({ action: "run_workflow", workflow: "Sneaky" }, pane(), root);
    expect(out).toMatchObject({ success: false });
    expect(String(out.error)).toMatch(/cannot be used/);
  });
});

describe("record_stop", () => {
  it("keeps the recording when the save fails, so a retry works", async () => {
    const root = await makeTempDir("mokun-workflows-");
    const host = pane();
    host.recorder.start("Retry");
    host.recorder.add({ action: "reload", args: {} });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(`${root}/.mokun`, "a file where the folder should be");
    const failed = await run({ action: "record_stop" }, host, root);
    expect(failed).toMatchObject({ success: false });
    expect(host.recorder.isActive()).toBe(true);
    const { rm } = await import("node:fs/promises");
    await rm(`${root}/.mokun`);
    expect(await run({ action: "record_stop" }, host, root)).toMatchObject({
      success: true,
      steps: 1
    });
    expect(host.recorder.isActive()).toBe(false);
  });
});

describe("withWorkflowSteps", () => {
  it("hands the plane the stored steps, and none when the file cannot be loaded", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Hosts",
      steps: [{ action: "navigate", args: { url: "https://pay.test/" } }]
    });
    const loaded = await withWorkflowSteps({ action: "run_workflow", workflow: "Hosts" }, root);
    expect(loaded.steps).toEqual([{ action: "navigate", url: "https://pay.test/" }]);
    const missing = await withWorkflowSteps(
      { action: "run_workflow", workflow: "Nope", steps: [{ action: "reload" }] },
      root
    );
    expect(missing.steps).toEqual([]);
  });
});
