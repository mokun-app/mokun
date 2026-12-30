import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { ToolOutcomePresentation } from "../../contracts/tool-outcome.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";
import { findMessageReasoningInMessages } from "../../ipc/turn-fidelity-details.js";
import { generateDiff } from "../../tools/workspace-write/diff.js";

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;
  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }
  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }
  getQaGateState(): undefined {
    return undefined;
  }
  getEvidenceLedger(): undefined {
    return undefined;
  }
  getSlicePlanActive(): boolean {
    return false;
  }
}

const numbered = (count: number): string[] => Array.from({ length: count }, (_, i) => `row ${i}`);

/** One `workspace_replace` over two files: two distant edits in the first, one in the second. */
function multiFileReplace(): { args: object; output: string; uiDiff: string } {
  const before = numbered(80);
  const after = [...before];
  after[4] = "row four";
  after.splice(70, 1);
  const test = ["def test_a():", "    assert True"];
  const args = {
    edits: [
      { path: "noten.py", old_string: "row 4", new_string: "row four" },
      { path: "noten.py", old_string: "row 70\n", new_string: "" },
      { path: "test_noten.py", old_string: "True", new_string: "True\n\ndef test_b():\n    pass" }
    ]
  };
  const output = JSON.stringify({
    success: true,
    files: [
      { path: "noten.py", additions: 1, deletions: 2, edits_applied: 2 },
      { path: "test_noten.py", additions: 3, deletions: 0, edits_applied: 1 }
    ],
    edits_requested: 3,
    edits_applied: 3
  });
  const uiDiff = [
    generateDiff(before.join("\n"), after.join("\n"), "noten.py"),
    generateDiff(
      test.join("\n"),
      [...test, "", "def test_b():", "    pass"].join("\n"),
      "test_noten.py"
    )
  ].join("\n\n");
  return { args, output, uiDiff };
}

describe("a write call that changed several files", () => {
  it("lists each file with its own counts, from the tool result to the Files Changed summary", () => {
    const store = new AgentStore({ messages: [] });
    const orchestrator = new FakeOrchestrator();
    new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, undefined, null).attach();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const { args, output, uiDiff } = multiFileReplace();
    const arguments_ = JSON.stringify(args);
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_replace",
      toolCallId: "call-1",
      arguments: arguments_
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_replace",
      toolCallId: "call-1",
      arguments: arguments_,
      output,
      uiDiff
    });

    const state = store.getState();
    const [step] = state.liveTurnPresentation?.steps ?? [];
    expect([step?.additions, step?.deletions]).toEqual([4, 2]);
    expect(state.liveTurnPresentation?.filesChanged).toEqual({
      files: [
        { path: "noten.py", displayName: "noten.py", additions: 1, deletions: 2 },
        { path: "test_noten.py", displayName: "test_noten.py", additions: 3, deletions: 0 }
      ],
      totalAdditions: 4,
      totalDeletions: 2
    });

    const message = state.messages.find((entry) => entry.toolCallId === "call-1");
    expect([message?.presentation?.additions, message?.presentation?.deletions]).toEqual([4, 2]);
    const details = findMessageReasoningInMessages(state.messages, message!.id);
    expect(details?.fileDiffs?.map((file) => file.path)).toEqual(["noten.py", "test_noten.py"]);
    expect(details?.fileDiffs?.[1]?.diff).toContain("+def test_b():");
    expect(details?.fileDiffs?.[0]?.diff).not.toContain("test_b");
  });
});

describe("a create call", () => {
  /** The live step and the stored row of one finished `workspace_create`. */
  function created(outcome: ToolOutcomePresentation) {
    const store = new AgentStore({ messages: [] });
    const orchestrator = new FakeOrchestrator();
    new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, undefined, null).attach();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const call = {
      orchestratorId: "main",
      toolName: "workspace_create",
      toolCallId: "call-1",
      arguments: JSON.stringify({ path: "noten.py", content: "grades = []" })
    };
    orchestrator.emit({ type: "tool_call", ...call });
    orchestrator.emit({ type: "tool_result", ...call, output: '{"success":true}', outcome });
    const state = store.getState();
    const row = state.messages.find((entry) => entry.toolCallId === "call-1");
    return [state.liveTurnPresentation?.steps[0], row?.presentation].map(
      (step) => step?.phrases?.title?.key
    );
  }

  it("reads as an edit where it replaced a file that was there", () => {
    expect(created({ status: "ok" })).toEqual(["created", "created"]);
    const replaced = { code: "host_upgrade", fields: { from: "create", to: "overwrite" } };
    expect(created({ status: "ok", notes: [replaced] })).toEqual(["edited", "edited"]);
  });
});
