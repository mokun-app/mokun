import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import type { BrowserPaneAgentSurface } from "../../browser-pane/browser-pane-agent-surface.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { shortenParameterDescription } from "../../parameter-description-shortener.js";
import { TOOL_CALL_PURPOSE_ARGUMENT } from "../tool-call-purpose.js";
import { browserPaneToolDefinition } from "../browser-pane-tools.js";
import { fakeAgent } from "./browser-pane-agent-fixture.js";
import { handleBrowserPaneTool } from "./browser-pane-tool-handlers.js";
import { BrowserPaneDrive } from "../../browser-pane/browser-pane-drive.js";

const ok = { ok: true, url: "http://localhost:3000/", title: "Shop" };

function host(
  overrides: Record<string, unknown> = {},
  answers: Partial<Record<keyof BrowserPaneAgentSurface, unknown>> = {}
) {
  const value = {
    state: vi.fn(() => ({ url: ok.url, title: ok.title })),
    isOpen: () => true,
    engine: {},
    interactions: {
      hover: vi.fn(async () => ok),
      drag: vi.fn(async () => ok),
      setValue: vi.fn(async () => ok),
      find: vi.fn(async () => ({
        matches: [{ ref: "e4", role: "button", name: "Add to cart" }],
        truncated: false
      })),
      emulate: vi.fn(async () => ok)
    },
    recorder: {
      noteSnapshot: vi.fn(),
      stableTargetOf: vi.fn(),
      isActive: vi.fn(() => false),
      add: vi.fn()
    },
    agent: fakeAgent({
      click: vi.fn(async () => ok),
      type: vi.fn(async () => ok),
      snapshot: vi.fn(async () => ({ url: ok.url, title: ok.title, snapshot: "- button" })),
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

async function run(args: Record<string, unknown>, target = host(), deps = {}) {
  const raw = await handleBrowserPaneTool("browser", args, target, deps);
  return { host: target, json: JSON.parse(raw ?? "null") as Record<string, unknown> };
}

describe("nested target keys", () => {
  it("reads the target object and the older flat keys as the same call", async () => {
    const nested = await run({ action: "hover", target: { ref: "e5" } });
    expect(nested.host.interactions.hover).toHaveBeenCalledWith({ ref: "e5" });
    const flat = await run({ action: "hover", selector: "[ref=e5]" });
    expect(flat.host.interactions.hover).toHaveBeenCalledWith({ ref: "e5" });
    const stringified = await run({ action: "hover", target: '{"role":"link","name":"Cart"}' });
    expect(stringified.host.interactions.hover).toHaveBeenCalledWith({
      role: "link",
      name: "Cart"
    });
  });

  it("scopes a snapshot with options.depth and types with options.submit", async () => {
    const snap = await run({ action: "snapshot", target: { ref: "e3" }, options: { depth: 2 } });
    expect(snap.host.agent.snapshot).toHaveBeenCalledWith({ target: { ref: "e3" }, depth: 2 });
    const typed = await run({
      action: "type",
      target: { role: "textbox", name: "Search" },
      value: "shoes",
      options: { submit: true }
    });
    expect(typed.host.agent.type).toHaveBeenCalledWith(
      { role: "textbox", name: "Search" },
      "shoes",
      {
        submit: true
      }
    );
  });
});

describe("click options", () => {
  it("passes button, count and modifiers, with the common key spellings normalised", async () => {
    const { host: h } = await run({
      action: "click",
      target: { ref: "e1" },
      options: { button: "Right", count: 2, modifiers: ["cmd", "shift"] }
    });
    expect(h.agent.click).toHaveBeenCalledWith(
      { ref: "e1" },
      { button: "right", count: 2, modifiers: ["Meta", "Shift"] }
    );
  });

  it("keeps a plain click plain and refuses an option it cannot read", async () => {
    const plain = await run({
      action: "click",
      target: { ref: "e1" },
      options: { button: "left" }
    });
    expect(plain.host.agent.click).toHaveBeenCalledWith({ ref: "e1" });
    for (const options of [{ button: "rigth" }, { count: 4 }, { modifiers: ["Hyper"] }]) {
      const bad = await run({ action: "click", target: { ref: "e1" }, options });
      expect(bad.json.success).toBe(false);
      expect(bad.host.agent.click).not.toHaveBeenCalled();
    }
  });
});

describe("drag, set_value, find and viewport", () => {
  it("drags between two targets and accepts a bare ref as the drop point", async () => {
    const both = await run({ action: "drag", target: { ref: "e1" }, to: { ref: "e2" } });
    expect(both.host.interactions.drag).toHaveBeenCalledWith({ ref: "e1" }, { ref: "e2" });
    const bare = await run({ action: "drag", target: { ref: "e1" }, to: "#bin" });
    expect(bare.host.interactions.drag).toHaveBeenCalledWith({ ref: "e1" }, { selector: "#bin" });
    const missing = await run({ action: "drag", target: { ref: "e1" } });
    expect(missing.json).toMatchObject({ success: false, action: "drag" });
    expect(missing.host.interactions.drag).not.toHaveBeenCalled();
  });

  it("sets text, a checkbox state and several options", async () => {
    const text = await run({
      action: "set_value",
      target: { role: "textbox", name: "Qty" },
      value: "3"
    });
    expect(text.host.interactions.setValue).toHaveBeenCalledWith(
      { role: "textbox", name: "Qty" },
      "3"
    );
    const state = await run({ action: "set_value", target: { ref: "e7" }, value: false });
    expect(state.host.interactions.setValue).toHaveBeenCalledWith({ ref: "e7" }, false);
    const several = await run({
      action: "set_value",
      target: { ref: "e8" },
      value: '["Red","Blue"]'
    });
    expect(several.host.interactions.setValue).toHaveBeenCalledWith({ ref: "e8" }, ["Red", "Blue"]);
    const bare = await run({ action: "set_value", text: "Express", role: "combobox" });
    expect(bare.json).toMatchObject({ success: false });
    const alone = await run({ action: "set_value", text: "Express" });
    expect(alone.json).toMatchObject({ success: false });
  });

  it("finds by role, name or text and lists the refs", async () => {
    const found = await run({ action: "find", query: "cart" });
    expect(found.host.interactions.find).toHaveBeenCalledWith({ target: { text: "cart" } });
    expect(found.json).toMatchObject({
      success: true,
      count: 1,
      matches: [{ ref: "e4", role: "button", name: "Add to cart" }],
      truncated: false
    });
    const empty = await run({ action: "find" });
    expect(empty.json).toMatchObject({ success: false, action: "find" });
  });

  it("emulates a preset, a size and a color scheme, and says what is unusable", async () => {
    const preset = await run({
      action: "viewport",
      viewport: { preset: "mobile", color_scheme: "dark" }
    });
    expect(preset.host.interactions.emulate).toHaveBeenCalledWith({
      preset: "mobile",
      colorScheme: "dark"
    });
    const bare = await run({ action: "viewport", viewport: "desktop" });
    expect(bare.host.interactions.emulate).toHaveBeenCalledWith({ preset: "desktop" });
    const size = await run({ action: "viewport", viewport: { width: "400", height: 700 } });
    expect(size.host.interactions.emulate).toHaveBeenCalledWith({ width: 400, height: 700 });
    for (const viewport of [{}, { preset: "watch" }, { width: 400 }]) {
      const bad = await run({ action: "viewport", viewport });
      expect(bad.json.success).toBe(false);
    }
  });

  it("answers an action that throws as a failed call", async () => {
    const h = host();
    h.interactions.hover.mockRejectedValueOnce(new Error("the hover menu closed"));
    const { json } = await run({ action: "hover", target: { ref: "e1" } }, h);
    expect(json).toMatchObject({ success: false, action: "hover" });
    expect(String(json.error)).toContain("hover");
  });
});

describe("zoomed screenshots", () => {
  it("passes region and scale to the host and echoes the region", async () => {
    const workspaceRoot = await makeTempDir("mokun-pane-zoom-");
    const { host: h, json } = await run(
      {
        action: "screenshot",
        region: { x: 10, y: 20, width: 300, height: 200 },
        options: { scale: 0.5 }
      },
      host(),
      { workspaceRoot }
    );
    expect(h.agent.screenshot).toHaveBeenCalledWith({
      region: { x: 10, y: 20, width: 300, height: 200 },
      scale: 0.5
    });
    expect(json).toMatchObject({
      success: true,
      region: { x: 10, y: 20, width: 300, height: 200 }
    });
  });

  it("refuses a half-written region or an out-of-range scale before capturing", async () => {
    const workspaceRoot = await makeTempDir("mokun-pane-zoom-");
    for (const args of [
      { region: { x: 1, y: 2 } },
      { options: { scale: 2 } },
      { options: { scale: "tiny" } }
    ]) {
      const { host: h, json } = await run({ action: "screenshot", ...args }, host(), {
        workspaceRoot
      });
      expect(json.success).toBe(false);
      expect(h.agent.screenshot).not.toHaveBeenCalled();
    }
  });

  it("takes the plain screenshot when no zoom is asked", async () => {
    const workspaceRoot = await makeTempDir("mokun-pane-zoom-");
    const { host: h } = await run({ action: "screenshot" }, host(), { workspaceRoot });
    expect(h.agent.screenshot).toHaveBeenCalledWith();
  });
});

describe("workflow recording of the newer actions", () => {
  it("records hover, drag and set_value with replayable arguments", async () => {
    const recorded: unknown[] = [];
    const h = host({
      recorder: {
        noteSnapshot: vi.fn(),
        stableTargetOf: vi.fn(),
        isActive: vi.fn(() => true),
        add: vi.fn((step: unknown) => recorded.push(step))
      }
    });
    await run({ action: "hover", target: { role: "link", name: "Menu" } }, h);
    await run(
      {
        action: "drag",
        target: { role: "listitem", name: "A" },
        to: { role: "listitem", name: "B" }
      },
      h
    );
    await run({ action: "set_value", target: { role: "checkbox", name: "Gift" }, value: true }, h);
    expect(recorded).toEqual([
      { action: "hover", args: { role: "link", name: "Menu" }, url: ok.url },
      {
        action: "drag",
        args: { role: "listitem", name: "A", to: { role: "listitem", name: "B" } },
        url: ok.url
      },
      { action: "set_value", args: { role: "checkbox", name: "Gift", value: true }, url: ok.url }
    ]);
  });
});

describe("browser schema grouping", () => {
  type Schema = {
    type?: string;
    properties?: Record<string, Schema>;
    items?: Schema;
    enum?: string[];
  };

  it("groups element, destination, region, viewport and options keys into typed objects", () => {
    for (const developerMode of [true, false]) {
      const fn = browserPaneToolDefinition(developerMode).function;
      expect((fn.description ?? "").length).toBeLessThanOrEqual(600);
      expect(fn.description).toContain("[ref=eN]");
      const props = (fn.parameters as Schema).properties!;
      expect(Object.keys(props).slice(0, 2)).toEqual(["action", "purpose"]);
      for (const key of ["target", "to", "region", "viewport", "options"]) {
        expect(props[key]?.type, key).toBe("object");
        expect(Object.keys(props[key]?.properties ?? {}).length, key).toBeGreaterThan(0);
        for (const [name, child] of Object.entries(props[key]!.properties!)) {
          expect(child.type, `${key}.${name}`).toBeTruthy();
        }
      }
      expect(props.steps?.type).toBe("array");
      expect(props.steps?.items?.type).toBe("object");
      expect(props.action?.enum).toEqual(
        expect.arrayContaining(["hover", "drag", "set_value", "find", "viewport", "batch"])
      );
      expect(Object.keys(props.target!.properties!)).toEqual([
        "ref",
        "selector",
        "role",
        "name",
        "text",
        "x",
        "y",
        "nth"
      ]);
      expect(props.expression !== undefined).toBe(developerMode);
    }
  });

  it("writes every parameter description so the frozen wire keeps it whole", () => {
    const cut: string[] = [];
    const walk = (node: Schema & { description?: string }, at: string) => {
      const text = node.description;
      if (text !== undefined && shortenParameterDescription(text) !== text) cut.push(at);
      for (const [name, child] of Object.entries(node.properties ?? {})) {
        if (name !== TOOL_CALL_PURPOSE_ARGUMENT) walk(child, `${at}.${name}`);
      }
      if (node.items) walk(node.items, `${at}[]`);
    };
    for (const developerMode of [true, false]) {
      for (const chromeEngine of [true, false]) {
        const { parameters } = browserPaneToolDefinition(developerMode, chromeEngine).function;
        walk(parameters as Schema, "browser");
      }
    }
    expect(cut).toEqual([]);
  });
});
