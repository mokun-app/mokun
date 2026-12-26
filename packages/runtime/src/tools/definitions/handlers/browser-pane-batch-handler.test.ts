import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import type { BrowserPaneAgentSurface } from "../../browser-pane/browser-pane-agent-surface.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { BROWSER_BATCH_MAX_STEPS } from "../../browser-pane/browser-pane-batch.js";
import { parseToolVisionMarker } from "../../tool-result-vision.js";
import { toolCallIsReadOnly } from "../../tool-effects.js";
import { fakeAgent } from "./browser-pane-agent-fixture.js";
import { handleBrowserPaneTool } from "./browser-pane-tool-handlers.js";
import { BrowserPaneDrive } from "../../browser-pane/browser-pane-drive.js";

const ok = { ok: true, url: "http://shop.test/cart", title: "Cart", detail: "page settled" };

function host(
  overrides: Record<string, unknown> = {},
  answers: Partial<Record<keyof BrowserPaneAgentSurface, unknown>> = {}
) {
  const value = {
    navigate: vi.fn(async () => ({ ...ok, detail: "" })),
    state: vi.fn(() => ({ url: ok.url, title: ok.title })),
    isOpen: () => true,
    engine: {},
    interactions: {},
    recorder: {
      noteSnapshot: vi.fn(),
      stableTargetOf: vi.fn(),
      isActive: vi.fn(() => false),
      add: vi.fn()
    },
    agent: fakeAgent({
      click: vi.fn(async () => ok),
      type: vi.fn(async () => ({ ...ok, detail: "focus textbox “Coupon” value=“SAVE5”" })),
      press: vi.fn(async () => ok),
      snapshot: vi.fn(async () => ({ url: ok.url, title: ok.title, snapshot: '- button "Pay"' })),
      screenshot: vi.fn(async () => ({
        mime: "image/png",
        base64: Buffer.from("png").toString("base64"),
        width: 40,
        height: 20
      })),
      ...answers
    }),
    ...overrides
  };
  Object.assign(value, {
    drive: new BrowserPaneDrive(() => undefined),
    // The dialog holding the page, read from the state the test fakes.
    blockingPrompt: () => {
      const prompt = (value.state() as { prompt?: { kind?: string } } | null)?.prompt;
      return prompt?.kind === "dialog" ? prompt : null;
    }
  });
  return value as unknown as BrowserPaneHost & typeof value;
}

async function batch(steps: unknown, target = host(), deps = {}) {
  const raw = await handleBrowserPaneTool("browser", { action: "batch", steps }, target, deps);
  const [first] = (raw ?? "").split("\n");
  return {
    host: target,
    raw: raw ?? "",
    json: JSON.parse(first ?? "null") as Record<string, unknown>
  };
}

describe("browser batch", () => {
  it("types, clicks and screenshots in one call, with the image attached", async () => {
    const workspaceRoot = await makeTempDir("mokun-batch-");
    const attach = vi.fn(async (sessionId: string, sourcePath: string) => ({
      id: "img-1",
      sessionId,
      originalPath: sourcePath,
      tempPath: sourcePath,
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 3,
      width: 40,
      height: 20,
      createdAt: 0
    }));
    const {
      host: h,
      raw,
      json
    } = await batch(
      [
        { action: "type", target: { role: "textbox", name: "Coupon" }, value: "SAVE5" },
        { action: "click", target: { role: "button", name: "Apply" } },
        { action: "screenshot" }
      ],
      host(),
      { workspaceRoot, sessionId: "s1", attachImageFromPath: attach }
    );
    expect(h.agent.type).toHaveBeenCalledWith({ role: "textbox", name: "Coupon" }, "SAVE5", {});
    expect(h.agent.click).toHaveBeenCalledWith({ role: "button", name: "Apply" });
    expect(json).toMatchObject({
      success: true,
      action: "batch",
      url: ok.url,
      title: "Cart",
      steps: 3,
      ran: 3
    });
    expect(json.results).toEqual([
      "1 type ok: focus textbox “Coupon” value=“SAVE5”",
      "2 click ok: page settled",
      "3 screenshot ok"
    ]);
    expect(json.output).toMatchObject({ width: 40, height: 20 });
    expect(parseToolVisionMarker(raw).refs).toEqual([expect.objectContaining({ id: "img-1" })]);
  });

  it("returns the last step's data as output", async () => {
    const { json } = await batch([
      { action: "click", target: { ref: "e2" } },
      { action: "snapshot" }
    ]);
    expect(json.output).toEqual({ snapshot: '- button "Pay"' });
  });

  it("stops at the first failed step and says which steps did not run", async () => {
    const h = host(
      {},
      { click: vi.fn(async () => ({ ...ok, ok: false, error: "Ref e9 is not on the page" })) }
    );
    const { json } = await batch(
      [
        { action: "press", key: "Tab" },
        { action: "click", target: { ref: "e9" } },
        { action: "type", value: "never" },
        { action: "screenshot" }
      ],
      h
    );
    expect(json).toMatchObject({ success: false, steps: 4, ran: 1, failed_step: 2, not_run: 2 });
    expect(json.results).toEqual([
      "1 press ok: page settled",
      "2 click FAILED: Ref e9 is not on the page"
    ]);
    expect(h.agent.type).not.toHaveBeenCalled();
    expect(h.agent.screenshot).not.toHaveBeenCalled();
  });

  it("stops when a step leaves a dialog waiting for the user", async () => {
    let dialog = false;
    const h = host(
      {
        state: vi.fn(() => ({
          url: ok.url,
          title: ok.title,
          ...(dialog
            ? {
                prompt: {
                  id: "p",
                  kind: "dialog",
                  site: "shop.test",
                  dialog: "confirm",
                  message: "Pay?"
                }
              }
            : {})
        }))
      },
      {
        click: vi.fn(async () => {
          dialog = true;
          return ok;
        })
      }
    );
    const { json } = await batch(
      [
        { action: "click", target: { ref: "e1" } },
        { action: "press", key: "Enter" }
      ],
      h
    );
    expect(json).toMatchObject({ success: false, failed_step: 2 });
    expect(String((json.results as string[])[1])).toContain("waiting for the user");
    expect(h.agent.press).not.toHaveBeenCalled();
  });

  it("records each successful step while a workflow records", async () => {
    const recorded: Array<{ action: string }> = [];
    const h = host({
      recorder: {
        noteSnapshot: vi.fn(),
        stableTargetOf: vi.fn(),
        isActive: vi.fn(() => true),
        add: vi.fn((step: { action: string }) => recorded.push(step))
      }
    });
    await batch(
      [
        { action: "click", target: { ref: "e1" } },
        { action: "press", key: "Enter" }
      ],
      h
    );
    expect(recorded.map((step) => step.action)).toEqual(["click", "press"]);
  });

  it("accepts the steps as a JSON string and navigation as the first step", async () => {
    const { host: h, json } = await batch(
      JSON.stringify([{ action: "navigate", url: "shop.test/cart" }, { action: "read_text" }]),
      host(
        {},
        {
          readText: vi.fn(async () => ({
            url: ok.url,
            title: "Cart",
            text: "Total 9",
            truncated: false
          }))
        }
      )
    );
    expect(h.navigate).toHaveBeenCalledWith("shop.test/cart", "agent", {});
    expect(json.output).toMatchObject({ text: "Total 9" });
  });
});

describe("browser batch refusals and stops", () => {
  const refused = async (steps: unknown) => {
    const { host: h, json } = await batch(steps);
    expect(json.success).toBe(false);
    expect(h.agent.click).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
    return String(json.error);
  };

  it("refuses an empty batch, too many steps and steps that are no calls", async () => {
    expect(await refused(undefined)).toContain("needs steps");
    expect(
      await refused(
        Array.from({ length: BROWSER_BATCH_MAX_STEPS + 1 }, () => ({ action: "press", key: "a" }))
      )
    ).toContain(`at most ${BROWSER_BATCH_MAX_STEPS}`);
    expect(
      await refused([{ action: "dance" }, { action: "click", target: { ref: "e1" } }])
    ).toMatch(/Step 1: .*known action/);
    expect(await refused(["click"])).toMatch(/Step 1/);
  });

  it("runs the valid prefix and reports where a later unusable step stopped it", async () => {
    const { host: h, json } = await batch([
      { action: "click", target: { ref: "e1" } },
      { action: "dance" }
    ]);
    expect(h.agent.click).toHaveBeenCalledTimes(1);
    expect(json).toMatchObject({ success: false, stopped_before_step: 2 });
    expect(String(json.stopped_reason)).toMatch(/known action/);
  });

  it("reads an evaluate step's value into its line, behind developer mode", async () => {
    const evaluate = vi.fn(async () => ({ ok: true, value: 3 }));
    const steps = [
      { action: "evaluate", expression: "document.querySelectorAll('li').length" },
      { action: "click", target: { ref: "e1" } }
    ];
    const { json } = await batch(steps, host({ developerMode: () => true }, { evaluate }));
    expect(json.success).toBe(true);
    expect((json.results as string[])[0]).toBe("1 evaluate ok: 3");

    const off = await batch(steps, host({ developerMode: () => false }, { evaluate }));
    expect(off.json).toMatchObject({ success: false, failed_step: 1 });
  });

  it("refuses batch, workflows, close and tab actions as the first step", async () => {
    for (const action of [
      "batch",
      "run_workflow",
      "record_start",
      "list_workflows",
      "close",
      "close_tab",
      "switch_tab",
      "new_tab",
      "tabs"
    ]) {
      expect(
        await refused([{ action }, { action: "click", target: { ref: "e1" } }]),
        action
      ).toMatch(/Step 1: .*cannot run inside a batch/);
    }
  });

  it("stops before a later batch, workflow, close or tab action and runs the steps before it", async () => {
    for (const action of ["batch", "run_workflow", "close", "tabs", "new_tab"]) {
      const { host: h, json } = await batch([
        { action: "click", target: { ref: "e1" } },
        { action }
      ]);
      expect(h.agent.click, action).toHaveBeenCalledTimes(1);
      expect(json, action).toMatchObject({ success: false, stopped_before_step: 2 });
      expect(String(json.stopped_reason), action).toMatch(/cannot run inside a batch/);
    }
  });

  it("allows one navigate, and only first", async () => {
    const later = await batch([
      { action: "click", target: { ref: "e1" } },
      { action: "navigate", url: "b.test" }
    ]);
    expect(later.host.agent.click).toHaveBeenCalledTimes(1);
    expect(later.host.navigate).not.toHaveBeenCalled();
    expect(later.json).toMatchObject({ success: false, stopped_before_step: 2 });
    expect(String(later.json.stopped_reason)).toMatch(/navigate can only be the first step/);

    const twice = await batch([
      { action: "navigate", url: "a.test" },
      { action: "navigate", url: "b.test" }
    ]);
    expect(twice.host.navigate).toHaveBeenCalledTimes(1);
    expect(twice.json).toMatchObject({ success: false, stopped_before_step: 2 });
  });

  it("lets an output step come last only: it runs, the rest is reported unrun", async () => {
    for (const action of ["snapshot", "read_text", "find", "screenshot"]) {
      const { host: h, json } = await batch([
        { action },
        { action: "click", target: { ref: "e1" } }
      ]);
      expect(h.agent.click, action).not.toHaveBeenCalled();
      expect(json, action).toMatchObject({ success: false, stopped_before_step: 2 });
      expect(String(json.stopped_reason), action).toMatch(/ends the batch/);
    }
  });
});

describe("browser batch effects", () => {
  it("is as strong as its strongest step", () => {
    const reads = { action: "batch", steps: [{ action: "snapshot" }] };
    expect(toolCallIsReadOnly("browser", reads)).toBe(true);
    expect(
      toolCallIsReadOnly("browser", { action: "batch", steps: [{ action: "find", query: "x" }] })
    ).toBe(true);
    const mixed = {
      action: "batch",
      steps: [{ action: "click", target: { ref: "e1" } }, { action: "screenshot" }]
    };
    expect(toolCallIsReadOnly("browser", mixed)).toBe(false);
    expect(toolCallIsReadOnly("browser", { action: "batch", steps: [{ action: "dance" }] })).toBe(
      false
    );
    expect(toolCallIsReadOnly("browser", { action: "batch" })).toBe(false);
    expect(toolCallIsReadOnly("browser", { action: "find", query: "x" })).toBe(true);
    // Resizing the pane's window changes no page.
    expect(toolCallIsReadOnly("browser", { action: "viewport", preset: "mobile" })).toBe(true);
    for (const action of ["hover", "drag", "set_value"]) {
      expect(toolCallIsReadOnly("browser", { action, target: { ref: "e1" } }), action).toBe(false);
    }
  });
});
