import { readFileSync } from "node:fs";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../agent/store/agent-store-types.js";
import { workflowFilePath, readWorkflow } from "../../tools/browser-pane/browser-pane-workflows.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { browserFlowStepsFromChat, userSaveWorkflow } from "./browser-pane-workflow-save.js";

interface Call {
  id: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  tool?: string;
}

const SNAPSHOT = [
  '- textbox "Query" [ref=e2]',
  '- button "Search" [ref=e3]',
  '- link "Docs" [ref=e4]'
].join("\n");

/** Assistant calls, their results and the per-turn steps, in the shape the store keeps them. */
function chat(calls: Call[]): StoreMessage[] {
  const messages: StoreMessage[] = [
    {
      id: "a1",
      order: 1,
      role: "assistant",
      text: "",
      createdAt: 1,
      toolCalls: calls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.tool ?? "browser", arguments: JSON.stringify(call.args) }
      })),
      turnPresentation: {
        turnId: "t1",
        startedAt: 1,
        steps: calls.map((call) => ({
          id: `step_${call.id}`,
          kind: "tool",
          phase: "completed",
          title: "",
          summary: "",
          icon: "web",
          toolCallId: call.id,
          toolName: call.tool ?? "browser"
        }))
      }
    } as StoreMessage
  ];
  calls.forEach((call, index) => {
    messages.push({
      id: `r${index}`,
      order: 2 + index,
      role: "tool",
      text: JSON.stringify(call.result),
      createdAt: 2,
      toolCallId: call.id,
      toolName: call.tool ?? "browser"
    });
  });
  return messages;
}

const ok = (action: string, extra: Record<string, unknown> = {}) => ({
  success: true,
  action,
  url: "https://shop.example.test/search",
  ...extra
});

const SEARCH_CALLS: Call[] = [
  {
    id: "c1",
    args: { action: "navigate", url: "https://shop.example.test/" },
    result: ok("navigate")
  },
  { id: "c2", args: { action: "snapshot" }, result: ok("snapshot", { snapshot: SNAPSHOT }) },
  {
    id: "c3",
    args: { action: "type", ref: "e2", value: "correct horse battery staple" },
    result: ok("type")
  },
  { id: "c4", args: { action: "click", ref: "e3" }, result: ok("click") },
  { id: "c5", args: { action: "read_text" }, result: ok("read_text") }
];

const ids = (calls: Call[]) => calls.map((call) => `step_${call.id}`);

describe("browserFlowStepsFromChat", () => {
  it("keeps page actions in order, names refs by role and name, skips reads", () => {
    const built = browserFlowStepsFromChat(chat(SEARCH_CALLS), ids(SEARCH_CALLS));
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.steps.map((step) => step.action)).toEqual(["navigate", "type", "click"]);
    expect(built.steps[2]!.args).toEqual({ role: "button", name: "Search" });
    expect(built.steps[2]!.url).toBe("https://shop.example.test/search");
  });

  it("uses a snapshot the card does not include to name its refs", () => {
    const built = browserFlowStepsFromChat(chat(SEARCH_CALLS), ["step_c4"]);
    expect(built).toMatchObject({ ok: true, steps: [{ action: "click" }] });
  });

  it("skips a failed call and refuses a call the format has no step for", () => {
    const failed: Call[] = [
      {
        id: "f1",
        args: { action: "click", text: "Buy" },
        result: { success: false, action: "click", error: "not found" }
      },
      {
        id: "f2",
        args: { action: "navigate", url: "https://shop.example.test/" },
        result: ok("navigate")
      }
    ];
    expect(browserFlowStepsFromChat(chat(failed), ids(failed))).toMatchObject({
      ok: true,
      steps: [{ action: "navigate" }]
    });
    const script: Call[] = [
      { id: "e1", args: { action: "evaluate", expression: "1" }, result: ok("evaluate") }
    ];
    expect(browserFlowStepsFromChat(chat(script), ids(script))).toEqual({
      ok: false,
      error: "The step “evaluate” cannot be part of an Ablauf."
    });
  });

  it("refuses an element that only a snapshot ref names", () => {
    const lone: Call[] = [{ id: "u1", args: { action: "click", ref: "e9" }, result: ok("click") }];
    const built = browserFlowStepsFromChat(chat(lone), ids(lone));
    expect(built).toMatchObject({ ok: false });
    expect(built.ok ? "" : built.error).toContain("snapshot ref");
  });

  it("refuses unknown steps, other tools and reads only", () => {
    expect(browserFlowStepsFromChat(chat(SEARCH_CALLS), ["step_gone"])).toMatchObject({
      ok: false
    });
    const other: Call[] = [{ id: "s1", tool: "shell", args: {}, result: { success: true } }];
    expect(browserFlowStepsFromChat(chat(other), ids(other))).toMatchObject({
      ok: false,
      error: "Only browser steps can be saved as an Ablauf."
    });
    expect(browserFlowStepsFromChat(chat(SEARCH_CALLS), ["step_c2", "step_c5"])).toEqual({
      ok: false,
      error: "These steps contain no page action to save."
    });
  });

  it("expands a finished batch and refuses an unfinished one", () => {
    const batch = (success: boolean): Call[] => [
      {
        id: "b1",
        args: {
          action: "batch",
          steps: [
            { action: "navigate", url: "https://shop.example.test/" },
            { action: "click", text: "Docs" }
          ]
        },
        result: success ? ok("batch") : { success: false, action: "batch", error: "step 2" }
      }
    ];
    expect(browserFlowStepsFromChat(chat(batch(true)), ["step_b1"])).toMatchObject({
      ok: true,
      steps: [{ action: "navigate" }, { action: "click" }]
    });
    expect(browserFlowStepsFromChat(chat(batch(false)), ["step_b1"])).toMatchObject({ ok: false });
  });
});

describe("userSaveWorkflow", () => {
  async function setup(calls: Call[]) {
    const workspaceRoot = await makeTempDir("mokun-flow-save-");
    const messages = chat(calls);
    const deps = {
      workspaceRoot,
      store: { getState: () => ({ messages }) }
    } as unknown as IpcServerDeps;
    return { workspaceRoot, deps };
  }

  it("stores the Ablauf without the typed text", async () => {
    const { workspaceRoot, deps } = await setup(SEARCH_CALLS);
    const result = await userSaveWorkflow(deps, {
      name: "Search Docs",
      stepIds: ids(SEARCH_CALLS)
    });
    expect(result).toEqual({ success: true, workflow: "Search Docs", steps: 3 });
    const text = readFileSync(workflowFilePath(workspaceRoot, "Search Docs"), "utf8");
    expect(text).not.toContain("correct horse");
    const stored = await readWorkflow(workspaceRoot, "Search Docs");
    expect(stored?.steps[1]).toMatchObject({ action: "type", args: { redacted: true } });
  });

  it("refuses a taken name unless asked to replace it, and bad input", async () => {
    const { deps } = await setup(SEARCH_CALLS);
    const input = { name: "Again", stepIds: ids(SEARCH_CALLS) };
    expect(await userSaveWorkflow(deps, input)).toMatchObject({ success: true });
    expect(await userSaveWorkflow(deps, input)).toMatchObject({ success: false, exists: true });
    expect(await userSaveWorkflow(deps, { ...input, replace: true })).toMatchObject({
      success: true
    });
    expect(await userSaveWorkflow(deps, { name: " ", stepIds: ids(SEARCH_CALLS) })).toMatchObject({
      success: false
    });
    expect(await userSaveWorkflow(deps, { name: "x", stepIds: [] })).toMatchObject({
      success: false
    });
  });
});
