import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import type { BrowserPaneAgentSurface } from "../../browser-pane/browser-pane-agent-surface.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { parseToolVisionMarker } from "../../tool-result-vision.js";
import { runWithToolCallSignal } from "../../../utils/tool-call-context.js";
import { BROWSER_PANE_TOOLS } from "../browser-pane-tools.js";
import { coerceNumberArg, targetFromArgs } from "../../browser-pane/browser-pane-arg-values.js";
import {
  coerceBrowserPaneAction,
  resolveBrowserPaneCall,
  resolveTabRef
} from "../../browser-pane/browser-pane-call.js";
import { BROWSER_PANE_READ_DEFAULT } from "../../browser-pane/browser-pane-diagnostics.js";
import { readWorkflow, saveWorkflow } from "../../browser-pane/browser-pane-workflows.js";
import { fakeAgent } from "./browser-pane-agent-fixture.js";
import { handleBrowserPaneTool } from "./browser-pane-tool-handlers.js";
import { BrowserPaneDrive } from "../../browser-pane/browser-pane-drive.js";

const okResult = { ok: true, url: "http://localhost:3000/", title: "App" };

function fakeHost(
  overrides: Partial<Record<keyof BrowserPaneHost, unknown>> = {},
  answers: Partial<Record<keyof BrowserPaneAgentSurface, unknown>> = {}
) {
  const host = {
    navigate: vi.fn(async () => okResult),
    back: vi.fn(async () => okResult),
    forward: vi.fn(async () => okResult),
    reload: vi.fn(async () => okResult),
    close: vi.fn(async () => undefined),
    state: vi.fn(() => ({ url: okResult.url, title: "App" })),
    developerMode: vi.fn(() => true),
    isOpen: vi.fn(() => true),
    engine: {},
    recorder: {
      noteSnapshot: vi.fn(),
      stableTargetOf: vi.fn(),
      isActive: vi.fn(() => false),
      start: vi.fn(),
      stop: vi.fn(() => null),
      peek: vi.fn(() => null),
      add: vi.fn()
    },
    agent: fakeAgent({
      click: vi.fn(async () => okResult),
      type: vi.fn(async () => okResult),
      press: vi.fn(async () => okResult),
      scroll: vi.fn(async () => okResult),
      waitFor: vi.fn(async () => okResult),
      snapshot: vi.fn(async () => ({ url: okResult.url, title: "App", snapshot: '- button "Go"' })),
      readText: vi.fn(async () => ({
        url: okResult.url,
        title: "App",
        text: "Hello",
        truncated: false
      })),
      screenshot: vi.fn(async () => ({
        mime: "image/png",
        base64: Buffer.from("png").toString("base64"),
        width: 2,
        height: 1
      })),
      ...answers
    }),
    ...overrides
  };
  if (!("drive" in host)) Object.assign(host, { drive: new BrowserPaneDrive(() => undefined) });
  if (!("blockingPrompt" in host))
    Object.assign(host, {
      // The dialog holding the page, read from the state the test fakes.
      blockingPrompt: () => {
        const prompt = (host.state as () => { prompt?: { kind?: string } } | null)()?.prompt;
        return prompt?.kind === "dialog" ? prompt : null;
      }
    });
  return host as unknown as BrowserPaneHost & typeof host;
}

async function call(args: Record<string, unknown>, host = fakeHost()) {
  const raw = await handleBrowserPaneTool("browser", args, host);
  return { host, json: JSON.parse(raw ?? "null") as Record<string, unknown> };
}

describe("handleBrowserPaneTool", () => {
  it("ignores other tools and reports a missing host", async () => {
    expect(await handleBrowserPaneTool("git", { action: "status" }, fakeHost())).toBeUndefined();
    const raw = await handleBrowserPaneTool("browser", { action: "snapshot" }, undefined);
    expect(JSON.parse(raw ?? "{}")).toEqual({
      success: false,
      action: "snapshot",
      error: "The browser is not available in this session."
    });
  });

  it("maps navigate and click with coerced targets", async () => {
    const nav = await call({ action: "open", url: "localhost:3000" });
    expect(nav.host.navigate).toHaveBeenCalledWith("localhost:3000", "agent", {});
    expect(nav.json).toMatchObject({
      success: true,
      action: "navigate",
      url: okResult.url,
      title: "App"
    });

    const click = await call({
      action: "click",
      target: '{"role":"button","name":"Sign in"}',
      nth: "1"
    });
    expect(click.host.agent.click).toHaveBeenCalledWith({
      role: "button",
      name: "Sign in",
      nth: 1
    });
    expect(click.json.hint).toBeUndefined();

    const byRef = await call({ action: "click", selector: "[ref=e12]", name: "Save" });
    expect(byRef.host.agent.click).toHaveBeenCalledWith({ ref: "e12", name: "Save" });
    const aliased = await call({ action: "click", ref: "f1e7" });
    expect(aliased.host.agent.click).toHaveBeenCalledWith({ ref: "f1e7" });
    const css = await call({ action: "click", selector: "#e12-panel" });
    expect(css.host.agent.click).toHaveBeenCalledWith({ selector: "#e12-panel" });

    const point = await call({ action: "click", x: "120", y: "40px" });
    expect(point.host.agent.click).toHaveBeenCalledWith({ x: 120, y: 40 });
  });

  it("treats text as the typed value unless another target is given", async () => {
    const focused = await call({ action: "type", text: "hello", submit: "true" });
    expect(focused.host.agent.type).toHaveBeenCalledWith(undefined, "hello", { submit: true });

    const targeted = await call({
      action: "type",
      target: { selector: ".search" },
      text: "slam"
    });
    expect(targeted.host.agent.type).toHaveBeenCalledWith({ selector: ".search" }, "slam", {});
    const field = await call({ action: "type", role: "textbox", name: "Email", value: "a@b.c" });
    expect(field.host.agent.type).toHaveBeenCalledWith(
      { role: "textbox", name: "Email" },
      "a@b.c",
      {}
    );

    const byText = await call({ action: "type", text: "Email", value: "a@b.c" });
    expect(byText.host.agent.type).toHaveBeenCalledWith({ text: "Email" }, "a@b.c", {});

    const missing = await call({ action: "type", role: "textbox" });
    expect(missing.json).toMatchObject({ success: false, action: "type" });
  });

  it("scopes a snapshot to its target and depth", async () => {
    const scoped = await call({ action: "snapshot", selector: "e18", depth: "2" });
    expect(scoped.host.agent.snapshot).toHaveBeenCalledWith({ target: { ref: "e18" }, depth: 2 });
    const whole = await call({ action: "snapshot" });
    expect(whole.host.agent.snapshot).toHaveBeenCalledWith({});
  });

  it("returns snapshot and read_text payloads", async () => {
    expect((await call({ action: "snapshot" })).json).toMatchObject({
      success: true,
      snapshot: '- button "Go"'
    });
    const read = await call({ action: "read_text" });
    expect(read.json).toMatchObject({ success: true, text: "Hello", truncated: false });
  });

  it("maps scroll, press, wait and close", async () => {
    const scroll = await call({ action: "scroll", delta_y: "-400" });
    expect(scroll.host.agent.scroll).toHaveBeenCalledWith({ deltaY: -400 });
    const press = await call({ action: "press", key: "Enter" });
    expect(press.host.agent.press).toHaveBeenCalledWith("Enter");
    const wait = await call({ action: "wait", text: "Welcome" });
    expect(wait.host.agent.waitFor).toHaveBeenCalledWith({ text: "Welcome" });
    const close = await call({ action: "close" });
    expect(close.host.close).toHaveBeenCalled();
    expect(close.json).toMatchObject({ success: true, action: "close" });
  });

  it("converts host rejections and unknown actions into JSON errors", async () => {
    const host = fakeHost(
      {},
      { snapshot: vi.fn(async () => Promise.reject(new Error("No page is open in the browser."))) }
    );
    expect((await call({ action: "snapshot" }, host)).json).toEqual({
      success: false,
      action: "snapshot",
      error: "No page is open in the browser."
    });
    expect((await call({ action: "dance" })).json).toMatchObject({
      success: false,
      action: "dance"
    });
  });

  it("saves a screenshot in the workspace and attaches it through the tool vision marker", async () => {
    const workspaceRoot = await makeTempDir("mokun-pane-shot-");
    const attach = vi.fn(async (sessionId: string, sourcePath: string) => ({
      id: "img-1",
      sessionId,
      originalPath: sourcePath,
      tempPath: sourcePath,
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 3,
      width: 2,
      height: 1,
      createdAt: 0
    }));
    const raw = await handleBrowserPaneTool("browser", { action: "screenshot" }, fakeHost(), {
      workspaceRoot,
      sessionId: "s1",
      attachImageFromPath: attach
    });
    const parsed = parseToolVisionMarker(raw ?? "");
    expect(parsed.refs).toEqual([expect.objectContaining({ id: "img-1", width: 2, height: 1 })]);
    const json = JSON.parse(parsed.text.split("\n")[0] ?? "{}") as { screenshot_path: string };
    expect(json.screenshot_path.startsWith(path.join(".mokun", "verify-screenshots"))).toBe(true);
    const handedOver = attach.mock.calls[0]![1];
    expect(handedOver).toBe(path.join(workspaceRoot, json.screenshot_path));
    expect(existsSync(handedOver)).toBe(true);
  });

  it("keeps the screenshot a readable workspace path when the model cannot see images", async () => {
    const workspaceRoot = await makeTempDir("mokun-pane-shot-");
    const attach = vi.fn();
    const raw = await handleBrowserPaneTool("browser", { action: "screenshot" }, fakeHost(), {
      workspaceRoot,
      sessionId: "s1",
      attachImageFromPath: attach,
      visionAvailable: false
    });
    const json = JSON.parse(raw ?? "{}") as { success: boolean; screenshot_path: string };
    expect(json.success).toBe(true);
    expect(attach).not.toHaveBeenCalled();
    expect(parseToolVisionMarker(raw ?? "").refs).toEqual([]);
    expect(existsSync(path.join(workspaceRoot, json.screenshot_path))).toBe(true);
    expect(path.isAbsolute(json.screenshot_path)).toBe(false);
  });

  it("reports the kept copy as screenshot_path, with or without vision, and attaches that copy", async () => {
    const workspaceRoot = await makeTempDir("mokun-pane-shot-");
    const keptRoot = await makeTempDir("mokun-pane-kept-");
    const keep = vi.fn(async (_sessionId: string, source: string) => {
      const kept = path.join(workspaceRoot, ".mokun", "attachments", "s1", path.basename(source));
      mkdirSync(path.dirname(kept), { recursive: true });
      copyFileSync(source, kept);
      return kept;
    });
    const outside = vi.fn(async (_sessionId: string, source: string) => {
      const kept = path.join(keptRoot, path.basename(source));
      copyFileSync(source, kept);
      return kept;
    });
    const noVision = await handleBrowserPaneTool("browser", { action: "screenshot" }, fakeHost(), {
      workspaceRoot,
      sessionId: "s1",
      keepToolImage: keep,
      visionAvailable: false
    });
    const inside = JSON.parse(noVision ?? "{}") as { screenshot_path: string };
    expect(inside.screenshot_path.startsWith(path.join(".mokun", "attachments", "s1"))).toBe(true);
    expect(existsSync(path.join(workspaceRoot, inside.screenshot_path))).toBe(true);

    const attach = vi.fn(async (sessionId: string, sourcePath: string) => ({
      id: "img-2",
      sessionId,
      originalPath: sourcePath,
      tempPath: sourcePath,
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 3,
      width: 2,
      height: 1,
      createdAt: 0
    }));
    const raw = await handleBrowserPaneTool("browser", { action: "screenshot" }, fakeHost(), {
      workspaceRoot,
      sessionId: "s1",
      keepToolImage: outside,
      attachImageFromPath: attach
    });
    const json = JSON.parse(parseToolVisionMarker(raw ?? "").text.split("\n")[0] ?? "{}") as {
      screenshot_path: string;
    };
    expect(path.isAbsolute(json.screenshot_path)).toBe(true);
    expect(attach.mock.calls[0]![1]).toBe(json.screenshot_path);
  });

  it("falls back to the pruned-folder path when the copy cannot be kept", async () => {
    const workspaceRoot = await makeTempDir("mokun-pane-shot-");
    const raw = await handleBrowserPaneTool("browser", { action: "screenshot" }, fakeHost(), {
      workspaceRoot,
      sessionId: "s1",
      keepToolImage: async () => {
        throw new Error("disk full");
      },
      visionAvailable: false
    });
    const json = JSON.parse(raw ?? "{}") as { success: boolean; screenshot_path: string };
    expect(json.success).toBe(true);
    expect(json.screenshot_path.startsWith(path.join(".mokun", "verify-screenshots"))).toBe(true);
  });
});

describe("agent tabs", () => {
  const tabs = [
    { id: "tab-1", title: "Docs — Example", url: "https://docs.example.com/", active: false },
    { id: "tab-2", title: "Login", url: "http://localhost:3000/login", active: true }
  ];
  const tabbedHost = () =>
    fakeHost({
      state: vi.fn(() => ({ url: tabs[1]!.url, title: "Login", tabs })),
      newTab: vi.fn(async () => okResult),
      selectTab: vi.fn(async () => okResult),
      closeTab: vi.fn(async () => okResult)
    });

  it("resolves a tab by id, position or title / url text", () => {
    expect(resolveTabRef(tabs, "tab-2")?.id).toBe("tab-2");
    expect(resolveTabRef(tabs, 0)?.id).toBe("tab-1");
    expect(resolveTabRef(tabs, "1")?.id).toBe("tab-2");
    expect(resolveTabRef(tabs, "docs")?.id).toBe("tab-1");
    expect(resolveTabRef(tabs, "localhost:3000")?.id).toBe("tab-2");
    expect(resolveTabRef(tabs, 7)).toBeUndefined();
    expect(resolveTabRef(tabs, "nothing like it")).toBeUndefined();
  });

  it("lists, opens, switches and closes tabs as the agent", async () => {
    const host = tabbedHost();
    const listed = await call({ action: "list_tabs" }, host);
    expect(listed.json).toMatchObject({ success: true, action: "tabs" });
    expect(listed.json.tabs).toEqual([
      {
        tab: "tab-1",
        index: 0,
        title: "Docs — Example",
        url: "https://docs.example.com/",
        active: false
      },
      { tab: "tab-2", index: 1, title: "Login", url: "http://localhost:3000/login", active: true }
    ]);

    await call({ action: "new_tab", url: "example.org" }, host);
    expect(host.newTab).toHaveBeenCalledWith("example.org", "agent", {});
    await call({ action: "new_tab" }, host);
    expect(host.newTab).toHaveBeenLastCalledWith(undefined, "agent", {});

    const switched = await call({ action: "switch_tab", value: "Docs" }, host);
    expect(host.selectTab).toHaveBeenCalledWith("tab-1", "agent");
    expect(switched.json).toMatchObject({
      success: true,
      action: "switch_tab",
      hint: "Call snapshot to see the updated page."
    });

    // Local models reach for other keys; position as a number works too.
    await call({ action: "close_tab", tab: 1 }, host);
    expect(host.closeTab).toHaveBeenCalledWith("tab-2", "agent");
  });

  it("answers an unknown tab with the list instead of guessing", async () => {
    const host = tabbedHost();
    const miss = await call({ action: "switch_tab", value: "tab-9" }, host);
    expect(miss.json).toMatchObject({ success: false, action: "switch_tab" });
    expect((miss.json.tabs as unknown[]).length).toBe(2);
    expect(host.selectTab).not.toHaveBeenCalled();
    const empty = await call(
      { action: "switch_tab", value: "0" },
      fakeHost({ state: vi.fn(() => null) })
    );
    expect(empty.json.error).toMatch(/No page is open/);
  });
});

describe("argument coercion", () => {
  it("normalizes actions and numbers", () => {
    expect(coerceBrowserPaneAction(" Read-Text ")).toBe("read_text");
    expect(coerceBrowserPaneAction("goto")).toBe("navigate");
    expect(coerceBrowserPaneAction(3)).toBeUndefined();
    expect(coerceNumberArg("12.5")).toBe(12.5);
    expect(coerceNumberArg("abc")).toBeUndefined();
    expect(coerceNumberArg(Number.POSITIVE_INFINITY)).toBeUndefined();
  });

  it("drops nth without a target", () => {
    expect(targetFromArgs({ nth: 2 }, { includeText: true })).toBeUndefined();
  });
});

describe("developer mode actions", () => {
  const logEntries = [{ kind: "console", level: "error", text: "boom", at: 1 }];
  const netEntries = [{ method: "GET", url: "https://a.test/", at: 1, status: 200, ok: true }];

  const run = (args: Record<string, unknown>, host: BrowserPaneHost) =>
    handleBrowserPaneTool("browser", args, host).then(
      (raw) => JSON.parse(raw ?? "null") as Record<string, unknown>
    );

  it("resolves the new actions", () => {
    expect(resolveBrowserPaneCall({ action: "console" })).toEqual({
      action: "console",
      max: undefined
    });
    expect(resolveBrowserPaneCall({ action: "network", limit: "5" })).toEqual({
      action: "network",
      max: 5
    });
    expect(resolveBrowserPaneCall({ action: "eval", code: "1 + 1" })).toEqual({
      action: "evaluate",
      expression: "1 + 1"
    });
  });

  it("lists console and network entries when developer mode is on", async () => {
    const host = fakeHost(
      {},
      {
        consoleLog: vi.fn(async () => ({
          url: "https://a.test/",
          title: "A",
          entries: logEntries
        })),
        networkLog: vi.fn(async () => ({ url: "https://a.test/", title: "A", entries: netEntries }))
      }
    );
    expect(await run({ action: "console" }, host)).toMatchObject({
      success: true,
      action: "console",
      count: 1,
      entries: logEntries
    });
    expect(await run({ action: "network" }, host)).toMatchObject({
      success: true,
      action: "network",
      count: 1,
      entries: netEntries
    });
  });

  it("returns only the newest window by default and honours an explicit max", async () => {
    const many = Array.from({ length: BROWSER_PANE_READ_DEFAULT + 20 }, (_, index) => ({
      kind: "console",
      level: "log",
      text: `line ${index}`,
      at: index
    }));
    const host = fakeHost(
      {},
      { consoleLog: vi.fn(async () => ({ url: "https://a.test/", title: "A", entries: many })) }
    );
    const byDefault = await run({ action: "console" }, host);
    const shown = byDefault.entries as Array<{ text: string }>;
    expect(byDefault.count).toBe(many.length);
    expect(shown).toHaveLength(BROWSER_PANE_READ_DEFAULT);
    expect(shown.at(-1)?.text).toBe(`line ${many.length - 1}`);
    expect(((await run({ action: "console", max: 3 }, host)).entries as unknown[]).length).toBe(3);
    expect(((await run({ action: "console", max: 0.5 }, host)).entries as unknown[]).length).toBe(
      BROWSER_PANE_READ_DEFAULT
    );
  });

  it("cuts a long evaluate result at a character boundary with a marker", async () => {
    const value = `a${"😀".repeat(5_000)}`;
    const host = fakeHost({}, { evaluate: vi.fn(async () => ({ ok: true, value })) });
    const json = await run({ action: "evaluate", expression: "x" }, host);
    const result = String(json.result);
    expect(result).toMatch(/\[truncated\]$/);
    expect(result).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    expect(result).not.toMatch(/(?<![\ud800-\udbff])[\udc00-\udfff]/);
  });

  it("refuses the developer actions when developer mode is off", async () => {
    const host = fakeHost({ developerMode: vi.fn(() => false) }, { consoleLog: vi.fn() });
    for (const action of ["console", "network", "evaluate"]) {
      const json = await run({ action }, host);
      expect(json.success, action).toBe(false);
      expect(String(json.error)).toMatch(/developer mode is off/i);
      expect(String(json.error)).toContain("Web & browser › Browser pane › Developer mode");
    }
    expect(host.agent.consoleLog).not.toHaveBeenCalled();
  });

  it("runs an expression, serializes the result, and reports failures", async () => {
    const host = fakeHost(
      {},
      { evaluate: vi.fn(async () => ({ ok: true, value: { answer: 42 } })) }
    );
    const ok = await run({ action: "evaluate", expression: "call()" }, host);
    expect(host.agent.evaluate).toHaveBeenCalledWith("call()");
    expect(ok).toMatchObject({ success: true, action: "evaluate", result: '{"answer":42}' });

    const failed = fakeHost(
      {},
      { evaluate: vi.fn(async () => ({ ok: false, error: "ReferenceError" })) }
    );
    expect(await run({ action: "evaluate", expression: "nope" }, failed)).toMatchObject({
      success: false,
      error: "ReferenceError"
    });

    const missing = await run({ action: "evaluate" }, host);
    expect(missing.success).toBe(false);
    expect(String(missing.error)).toMatch(/needs an expression/);
  });
});

describe("workflow actions", () => {
  const run = (
    args: Record<string, unknown>,
    host: BrowserPaneHost,
    deps: { workspaceRoot?: string } = {}
  ) =>
    handleBrowserPaneTool("browser", args, host, deps).then(
      (raw) => JSON.parse(raw ?? "null") as Record<string, unknown>
    );

  it("records a successful page action while recording, and nothing when not", async () => {
    const recorded: unknown[] = [];
    const host = fakeHost({
      recorder: {
        noteSnapshot: vi.fn(),
        stableTargetOf: vi.fn(),
        isActive: vi.fn(() => true),
        add: vi.fn((step: unknown) => recorded.push(step))
      }
    });
    await handleBrowserPaneTool("browser", { action: "click", role: "button", name: "Go" }, host);
    expect(recorded).toEqual([
      { action: "click", args: { role: "button", name: "Go" }, url: okResult.url }
    ]);

    await handleBrowserPaneTool("browser", { action: "snapshot" }, fakeHost());
    expect(host.recorder.add).toHaveBeenCalledTimes(1);
  });

  it("starts a recording, refuses a second start, and saves on stop", async () => {
    const root = await makeTempDir("mokun-workflows-");
    const steps = [{ action: "navigate", args: { url: "https://a.test" } }];
    const host = fakeHost({
      recorder: {
        noteSnapshot: vi.fn(),
        stableTargetOf: vi.fn(),
        isActive: vi.fn(() => false),
        start: vi.fn(),
        peek: vi.fn(() => ({ name: "Login", steps })),
        stop: vi.fn(() => ({ name: "Login", steps }))
      }
    });
    const started = await run({ action: "record_start", workflow: "Login" }, host, {
      workspaceRoot: root
    });
    expect(host.recorder.start).toHaveBeenCalledWith("Login");
    expect(started).toMatchObject({ success: true, workflow: "Login" });

    const stopping = await run({ action: "record_stop" }, host, { workspaceRoot: root });
    expect(stopping).toMatchObject({ success: true, workflow: "Login", steps: 1 });
    expect((await readWorkflow(root, "Login"))?.steps).toHaveLength(1);
  });

  it("refuses record_stop with nothing recording and lists saved workflows", async () => {
    const root = await makeTempDir("mokun-workflows-");
    const stopped = await run({ action: "record_stop" }, fakeHost(), { workspaceRoot: root });
    expect(stopped.success).toBe(false);
    expect(String(stopped.error)).toMatch(/No recording/);

    await saveWorkflow(root, { name: "Flow", now: 3, steps: [{ action: "reload", args: {} }] });
    const listed = await run({ action: "list_workflows" }, fakeHost(), { workspaceRoot: root });
    expect(listed).toMatchObject({
      success: true,
      workflows: [{ name: "Flow", stepCount: 1, updatedAt: 3 }]
    });
  });

  it("replays a saved workflow and stops at the first failed step", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Flow",
      steps: [
        { action: "navigate", args: { url: "https://a.test" } },
        { action: "click", args: { role: "button", name: "Go" } }
      ]
    });
    const host = fakeHost();
    const json = await run({ action: "run_workflow", workflow: "Flow" }, host, {
      workspaceRoot: root
    });
    expect(json).toMatchObject({ success: true, action: "run_workflow", steps: 2, ran: 2 });
    expect(host.navigate).toHaveBeenCalledWith(
      "https://a.test",
      "agent",
      expect.objectContaining({})
    );
    expect(host.agent.click).toHaveBeenCalled();

    await saveWorkflow(root, {
      name: "Broken",
      steps: [
        { action: "navigate", args: { url: "https://a.test" } },
        { action: "click", args: {} }
      ]
    });
    const broken = await run({ action: "run_workflow", workflow: "Broken" }, fakeHost(), {
      workspaceRoot: root
    });
    expect(broken).toMatchObject({ success: false, steps: 2, ran: 1 });
    expect((broken.results as Array<Record<string, unknown>>)[1]).toMatchObject({ success: false });
  });

  it("stops a replay at a typed step whose text was never stored", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Login",
      steps: [
        { action: "type", args: { role: "textbox", name: "Password", value: "hunter2-secret" } },
        { action: "click", args: { role: "button", name: "Go" } }
      ]
    });
    const host = fakeHost();
    const json = await run({ action: "run_workflow", workflow: "Login" }, host, {
      workspaceRoot: root
    });
    expect(json).toMatchObject({ success: false, steps: 2, ran: 0 });
    expect(host.agent.type).not.toHaveBeenCalled();
    expect(host.agent.click).not.toHaveBeenCalled();
  });

  it("reports a missing workflow and a session without a workspace", async () => {
    const root = await makeTempDir("mokun-workflows-");
    const missing = await run({ action: "run_workflow", workflow: "Nope" }, fakeHost(), {
      workspaceRoot: root
    });
    expect(missing.success).toBe(false);
    expect(String(missing.error)).toMatch(/No workflow/);

    const noRoot = await run({ action: "list_workflows" }, fakeHost());
    expect(noRoot.success).toBe(false);
    expect(String(noRoot.error)).toMatch(/not available/);
  });
});

describe("browser tool schema", () => {
  it("is one frontdoor with at most 15 optional keys, purpose right after action", () => {
    expect(BROWSER_PANE_TOOLS).toHaveLength(1);
    const fn = BROWSER_PANE_TOOLS[0]!.function;
    expect(fn.name).toBe("browser");
    expect((fn.description ?? "").length).toBeLessThanOrEqual(600);
    const params = fn.parameters as { properties: Record<string, unknown>; required: string[] };
    expect(params.required).toEqual(["action"]);
    expect(Object.keys(params.properties).length - params.required.length).toBeLessThanOrEqual(15);
    expect(Object.keys(params.properties).slice(0, 2)).toEqual(["action", "purpose"]);
  });
});

describe("page prompts the user answers", () => {
  const dialog = {
    id: "prompt-1",
    kind: "dialog" as const,
    site: "shop.test",
    dialog: "confirm" as const,
    message: "Delete the cart?"
  };

  it("refuses page actions while a dialog stops the page, and says what to do", async () => {
    const host = fakeHost({
      state: vi.fn(() => ({ url: okResult.url, title: "Shop", prompt: dialog }))
    });
    const { json } = await call({ action: "click", selector: "#buy" }, host);
    expect(json.success).toBe(false);
    expect(String(json.error)).toContain('a confirm dialog from shop.test: "Delete the cart?"');
    expect(host.agent.click).not.toHaveBeenCalled();
    expect((await call({ action: "tabs" }, host)).json.success).toBe(true);
  });

  it("refuses page actions for a dialog queued behind an older file prompt", async () => {
    const host = fakeHost({
      state: vi.fn(() => ({
        url: okResult.url,
        title: "Shop",
        prompt: { id: "prompt-0", kind: "file", site: "shop.test", multiple: false }
      })),
      blockingPrompt: vi.fn(() => dialog)
    });
    const { json } = await call({ action: "click", selector: "#buy" }, host);
    expect(json.success).toBe(false);
    expect(String(json.error)).toContain("confirm dialog from shop.test");
    expect(host.agent.click).not.toHaveBeenCalled();
  });

  it("names a non-blocking prompt in the result", async () => {
    const host = fakeHost({
      state: vi.fn(() => ({
        url: okResult.url,
        title: "Login",
        prompt: { id: "prompt-2", kind: "passkey", site: "login.test", operation: "sign_in" }
      }))
    });
    const { json } = await call({ action: "click", selector: "#passkey" }, host);
    expect(json).toMatchObject({
      success: true,
      waitingOnUser: "a passkey request from login.test"
    });
  });
});

describe("a stopped turn", () => {
  it("answers at once even when the page call never returns", async () => {
    const host = fakeHost({ navigate: vi.fn(() => new Promise<never>(() => undefined)) });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    const raw = await runWithToolCallSignal(controller.signal, () =>
      handleBrowserPaneTool("browser", { action: "navigate", url: "https://example.test/" }, host)
    );
    expect(JSON.parse(raw ?? "null")).toMatchObject({
      success: false,
      action: "navigate",
      error: expect.stringContaining("Stopped")
    });
  });

  it("does not start a call once the turn is cancelled", async () => {
    const host = fakeHost();
    const controller = new AbortController();
    controller.abort();
    const raw = await runWithToolCallSignal(controller.signal, () =>
      handleBrowserPaneTool("browser", { action: "click", selector: "#go" }, host)
    );
    expect(JSON.parse(raw ?? "null")).toMatchObject({ success: false });
    expect(host.agent.click).not.toHaveBeenCalled();
  });
});

describe("what an action reports beside its own effect", () => {
  it("carries the tab change and the page errors of the host's answer", async () => {
    const host = fakeHost(
      {},
      {
        click: vi.fn(async () => ({
          ...okResult,
          tabChange: { count: 2, activeTab: "tab-2", url: "https://example.test/new", opened: 1 },
          pageErrors: { count: 1, first: "TypeError: x is undefined" }
        }))
      }
    );
    const { json } = await call({ action: "click", selector: "#go" }, host);
    expect(json).toMatchObject({
      tabChange: { activeTab: "tab-2", opened: 1 },
      pageErrors: { count: 1, first: "TypeError: x is undefined" }
    });
  });
});
