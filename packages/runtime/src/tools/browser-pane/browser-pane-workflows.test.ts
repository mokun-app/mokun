import { describe, expect, it } from "vitest";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";

import {
  BROWSER_WORKFLOWS_REL_DIR,
  BROWSER_WORKFLOW_MAX_BYTES,
  BROWSER_WORKFLOW_MAX_STEPS,
  BrowserWorkflowRecorder,
  loadWorkflow,
  stableTargetsByRef,
  browserWorkflowStepFromUserInput,
  deleteWorkflow,
  listWorkflows,
  parseWorkflow,
  readWorkflow,
  saveWorkflow,
  slugifyWorkflowName,
  workflowFilePath,
  type BrowserWorkflowStep
} from "./browser-pane-workflows.js";

const step = (action: BrowserWorkflowStep["action"], args: Record<string, unknown>) => ({
  action,
  args
});

describe("slugifyWorkflowName", () => {
  it("collapses to a filename-safe slug and never escapes the folder", () => {
    expect(slugifyWorkflowName("Buy Coffee!")).toBe("buy-coffee");
    expect(slugifyWorkflowName("../../etc/passwd")).toBe("etc-passwd");
    expect(slugifyWorkflowName("///")).toMatch(/^workflow-[0-9a-f]{8}$/);
    expect(slugifyWorkflowName("")).toBe("workflow");
    expect(slugifyWorkflowName("Кофе купить")).toBe("кофе-купить");
    expect(slugifyWorkflowName("コーヒーを買う")).toBe("コーヒーを買う");
    expect(slugifyWorkflowName("شراء القهوة")).toBe("شراء-القهوة");
    expect(slugifyWorkflowName("A".repeat(200))).toHaveLength(60);
    const file = workflowFilePath("/ws", "../secrets");
    expect(path.dirname(file)).toBe(path.join("/ws", BROWSER_WORKFLOWS_REL_DIR));
  });
});

describe("parseWorkflow", () => {
  it("keeps a valid workflow whole", () => {
    const parsed = parseWorkflow({
      name: "Login",
      createdAt: 1,
      updatedAt: 2,
      steps: [
        { action: "navigate", args: { url: "https://a.test" }, url: "https://a.test" },
        { action: "click" }
      ]
    });
    expect(parsed?.steps).toEqual([
      { action: "navigate", args: { url: "https://a.test" }, url: "https://a.test" },
      { action: "click", args: {} }
    ]);
  });

  it("refuses a file with any step outside the recordable actions or shape", () => {
    const base = { name: "Bad", steps: [{ action: "reload", args: {} }] };
    for (const bad of [
      { action: "evaluate", args: { expression: "1" } },
      { action: "read_text", args: {} },
      { action: "click", args: { action: "evaluate", expression: "1" } },
      { action: "click", args: "nope" },
      "nope"
    ]) {
      expect(
        parseWorkflow({ ...base, steps: [...base.steps, bad] }),
        JSON.stringify(bad)
      ).toBeNull();
    }
  });

  it("bounds the step count and the file size", async () => {
    const many = Array.from({ length: BROWSER_WORKFLOW_MAX_STEPS + 1 }, () => ({
      action: "reload",
      args: {}
    }));
    expect(parseWorkflow({ name: "Long", steps: many })).toBeNull();

    const root = await makeTempDir("mokun-workflows-");
    const file = workflowFilePath(root, "Huge");
    await mkdir(path.dirname(file), { recursive: true });
    const padding = "x".repeat(BROWSER_WORKFLOW_MAX_BYTES);
    await writeFile(file, JSON.stringify({ name: "Huge", steps: [], padding }));
    expect(await loadWorkflow(root, "Huge")).toEqual({ ok: false, reason: "unreadable" });
    expect(await loadWorkflow(root, "Absent")).toEqual({ ok: false, reason: "missing" });
  });

  it("rejects values without a usable name", () => {
    expect(parseWorkflow(null)).toBeNull();
    expect(parseWorkflow({ name: "  " })).toBeNull();
    expect(parseWorkflow("x")).toBeNull();
  });
});

describe("browserWorkflowStepFromUserInput", () => {
  it("maps user events to replayable steps and skips pointer moves", () => {
    expect(browserWorkflowStepFromUserInput({ kind: "click", x: 3, y: 4 })).toEqual({
      action: "click",
      args: { x: 3, y: 4 }
    });
    expect(browserWorkflowStepFromUserInput({ kind: "text", text: "hi" })).toEqual({
      action: "type",
      args: { text: "hi" }
    });
    expect(
      browserWorkflowStepFromUserInput({ kind: "key", key: "a", modifiers: ["Meta"] })
    ).toEqual({ action: "press", args: { key: "Meta+a" } });
    expect(
      browserWorkflowStepFromUserInput({ kind: "wheel", x: 0, y: 0, deltaX: 0, deltaY: 120 })
    ).toEqual({ action: "scroll", args: { delta_y: 120 } });
    expect(browserWorkflowStepFromUserInput({ kind: "move", x: 1, y: 2 })).toBeNull();
  });
});

describe("workflow store", () => {
  it("round-trips a saved workflow and reads it by name", async () => {
    const root = await makeTempDir("mokun-workflows-");
    const saved = await saveWorkflow(root, {
      name: "Checkout flow",
      now: 100,
      steps: [
        step("navigate", { url: "https://shop.test" }),
        step("click", { role: "button", name: "Buy" })
      ]
    });
    expect(saved).toMatchObject({ name: "Checkout flow", createdAt: 100, updatedAt: 100 });

    const onDisk = JSON.parse(await readFile(workflowFilePath(root, "Checkout flow"), "utf8")) as {
      steps: unknown[];
    };
    expect(onDisk.steps).toHaveLength(2);

    expect(await readWorkflow(root, "checkout-flow")).toEqual(saved);
  });

  it("lists workflows newest first with step counts", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, { name: "Older", now: 1, steps: [step("reload", {})] });
    await saveWorkflow(root, {
      name: "Newer",
      now: 5,
      steps: [step("navigate", { url: "https://a.test" }), step("reload", {})]
    });
    expect(await listWorkflows(root)).toEqual([
      { name: "Newer", stepCount: 2, updatedAt: 5 },
      { name: "Older", stepCount: 1, updatedAt: 1 }
    ]);
  });

  it("returns an empty list before the folder exists and on unreadable files", async () => {
    const root = await makeTempDir("mokun-workflows-");
    expect(await listWorkflows(root)).toEqual([]);
    expect(await readWorkflow(root, "missing")).toBeNull();
  });

  it("deletes a workflow and reports the second delete as absent", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, { name: "Temp", now: 1, steps: [step("reload", {})] });
    expect(await deleteWorkflow(root, "Temp")).toBe(true);
    expect(await deleteWorkflow(root, "Temp")).toBe(false);
    expect(await listWorkflows(root)).toEqual([]);
  });
});

describe("typed text in a saved workflow", () => {
  it("never reaches the file: typed values and single-key typing are redacted", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Login",
      now: 1,
      steps: [
        step("navigate", { url: "https://shop.test/login" }),
        step("type", { role: "textbox", name: "Password", value: "hunter2-secret", submit: true }),
        step("type", { text: "user-typed-secret" }),
        step("press", { key: "p" }),
        step("press", { key: "Shift+A" }),
        step("press", { key: "Enter" }),
        step("press", { key: "Meta+a" })
      ]
    });
    const raw = await readFile(workflowFilePath(root, "Login"), "utf8");
    for (const secret of ["hunter2-secret", "user-typed-secret", '"p"', "Shift+A"]) {
      expect(raw).not.toContain(secret);
    }
    const stored = await readWorkflow(root, "Login");
    expect(stored?.steps.map((s) => s.action)).toEqual([
      "navigate",
      "type",
      "type",
      "press",
      "press"
    ]);
    expect(stored?.steps[1]?.args).toEqual({
      role: "textbox",
      name: "Password",
      submit: true,
      redacted: true
    });
    expect(stored?.steps[3]?.args).toEqual({ key: "Enter" });
  });
});

describe("set_value in a saved workflow", () => {
  it("keeps a checkbox state and drops any text or option written into a field", async () => {
    const root = await makeTempDir("mokun-workflows-");
    await saveWorkflow(root, {
      name: "Checkout",
      now: 1,
      steps: [
        step("hover", { role: "link", name: "Account" }),
        step("set_value", { role: "checkbox", name: "Gift wrap", value: true }),
        step("set_value", { role: "textbox", name: "Card number", value: "4000-secret-card" }),
        step("set_value", { role: "combobox", name: "Size", value: ["Large-secret"] }),
        step("drag", { role: "listitem", name: "A", to: { role: "listitem", name: "B" } })
      ]
    });
    const raw = await readFile(workflowFilePath(root, "Checkout"), "utf8");
    for (const secret of ["4000-secret-card", "Large-secret"]) expect(raw).not.toContain(secret);
    const stored = await readWorkflow(root, "Checkout");
    expect(stored?.steps.map((s) => s.action)).toEqual([
      "hover",
      "set_value",
      "set_value",
      "set_value",
      "drag"
    ]);
    expect(stored?.steps[1]?.args).toEqual({ role: "checkbox", name: "Gift wrap", value: true });
    expect(stored?.steps[2]?.args).toEqual({
      role: "textbox",
      name: "Card number",
      redacted: true
    });
    expect(stored?.steps[3]?.args).toMatchObject({ redacted: true });
  });
});

describe("stableTargetsByRef", () => {
  const snapshot = [
    "- main [ref=e1]:",
    '  - button "Save" [ref=e2]',
    '  - button "Save as" [ref=e3]',
    '  - link "Next" [ref=e4]',
    '  - link "Next" [ref=e5]',
    "  - button [ref=e6]"
  ].join("\n");

  it("names an element by role and name, with nth only among exact twins", () => {
    const stable = stableTargetsByRef(snapshot);
    expect(stable.get("e3")).toEqual({ role: "button", name: "Save as" });
    expect(stable.get("e4")).toEqual({ role: "link", name: "Next", nth: 0 });
    expect(stable.get("e5")).toEqual({ role: "link", name: "Next", nth: 1 });
  });

  it("leaves out an element no role+name would find alone", () => {
    const stable = stableTargetsByRef(snapshot);
    expect(stable.has("e2")).toBe(false);
    expect(stable.has("e6")).toBe(false);
    expect(stable.has("e1")).toBe(false);
  });
});

describe("BrowserWorkflowRecorder.peek", () => {
  it("keeps the recording running until stop", () => {
    const recorder = new BrowserWorkflowRecorder();
    recorder.start("Keep");
    recorder.add({ action: "reload", args: {} });
    expect(recorder.peek()?.steps).toHaveLength(1);
    expect(recorder.isActive()).toBe(true);
    expect(recorder.stop()?.steps).toHaveLength(1);
    expect(recorder.peek()).toBeNull();
  });
});

describe("BrowserWorkflowRecorder.addUserInput", () => {
  it("records a press and release at one spot as a click and a long move as a drag", () => {
    const recorder = new BrowserWorkflowRecorder();
    recorder.start("Slide");
    recorder.addUserInput({ kind: "down", x: 10, y: 10 }, "https://shop.test/");
    recorder.addUserInput({ kind: "move", x: 40, y: 10 }, "https://shop.test/");
    recorder.addUserInput({ kind: "up", x: 12, y: 11 }, "https://shop.test/");
    recorder.addUserInput({ kind: "down", x: 10, y: 10 }, "https://shop.test/");
    recorder.addUserInput({ kind: "up", x: 90, y: 40 }, "https://shop.test/");
    recorder.addUserInput({ kind: "up", x: 5, y: 5 }, "https://shop.test/");
    expect(recorder.peek()?.steps).toEqual([
      { action: "click", args: { x: 10, y: 10 }, url: "https://shop.test/" },
      { action: "drag", args: { x: 10, y: 10, to: { x: 90, y: 40 } }, url: "https://shop.test/" }
    ]);
  });
});
