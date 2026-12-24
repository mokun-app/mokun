import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import {
  CONTROL_REFRESH_TURNS,
  controlNeedsWrite,
  deliverControlsToHistory,
  type ControlDeliveryHost,
  type ServedControl
} from "./run-control-delivery.js";
import { renderDerivedContextNotices } from "./history/history-message-sanitizer.js";
import { ReplayTraceRecorder } from "../../replay/trace-recorder.js";
import { aggregateSubmitTelemetry } from "../../replay/submit-telemetry.js";
import { SubmitInputState } from "./host-submit-input-state.js";

function makeHost(): ControlDeliveryHost & {
  messages: ProviderMessage[];
  loop: { output: { turnCount: number } };
  submitInput: SubmitInputState;
} {
  const messages: ProviderMessage[] = [
    { role: "system", content: "You are Mokun." },
    { role: "user", content: "fix the parser" }
  ];
  const loop = { output: { turnCount: 1 } };
  return {
    messages,
    loop,
    run: { activeLoopCtx: loop },
    controlDeliveries: new Map(),
    submitInput: new SubmitInputState(),
    history: {
      getHistory: () => messages,
      addMessage: (message) => {
        messages.push(message);
      }
    }
  };
}

const control = (key: string, content: string, commanding = true): ServedControl => ({
  key,
  message: { role: "system", content },
  commanding
});

/** One tool-loop step: the assistant calls a tool and the result follows it. */
const toolStep = (host: { messages: ProviderMessage[] }, id: string): void => {
  host.messages.push(
    {
      role: "assistant",
      content: "",
      tool_calls: [{ id, type: "function", function: { name: "workspace_read", arguments: "{}" } }]
    },
    { role: "tool", tool_call_id: id, content: "ok" }
  );
};

/** The request view as the next turn builds it from history. */
const requestView = (host: { messages: ProviderMessage[] }) =>
  renderDerivedContextNotices(host.messages.map((m) => ({ ...m })));

describe("run-control delivery (append-only)", () => {
  it("writes a control once and keeps the served request a prefix of the next", () => {
    const host = makeHost();
    const recovery = control("recovery", "[RECOVERY MODE: write] act now");

    const first = deliverControlsToHistory(host, requestView(host), [recovery]);
    toolStep(host, "call-1");
    host.loop.output.turnCount = 2;
    const second = deliverControlsToHistory(host, requestView(host), [recovery]);

    expect(host.messages.filter((m) => m.content === recovery.message.content)).toHaveLength(1);
    expect(JSON.stringify(second.slice(0, first.length))).toBe(JSON.stringify(first));
  });

  it("writes an unchanged commanding control again behind a kept answer, so no request ends on it", () => {
    const host = makeHost();
    const nudge = control("auto-verify", "[RECOVERY MODE: verification] fix the failing check");
    const first = deliverControlsToHistory(host, requestView(host), [nudge]);
    host.messages.push({ role: "assistant", content: "All done." });
    host.loop.output.turnCount = 2;

    expect(controlNeedsWrite(host, nudge)).toBe(true);
    const second = deliverControlsToHistory(host, requestView(host), [nudge]);

    expect(host.messages.filter((m) => m.content === nudge.message.content)).toHaveLength(2);
    expect(host.messages.at(-1)?.content).toBe(nudge.message.content);
    expect(second.at(-1)?.role).not.toBe("assistant");
    // Append-only: the first request stays a prefix of the second.
    expect(JSON.stringify(second.slice(0, first.length))).toBe(JSON.stringify(first));
  });

  it("re-writes only the first of several commanding controls behind a kept answer", () => {
    const host = makeHost();
    const nudge = control("auto-verify", "[RECOVERY MODE: verification] fix the failing check");
    const reminder = control("todo-reminder", "[TODOS] two items are still open");
    const first = deliverControlsToHistory(host, requestView(host), [nudge, reminder]);
    host.messages.push({ role: "assistant", content: "All done." });
    host.loop.output.turnCount = 2;
    const before = host.messages.length;

    const second = deliverControlsToHistory(host, requestView(host), [nudge, reminder]);

    expect(host.messages.slice(before).map((m) => m.content)).toEqual([nudge.message.content]);
    expect(second.at(-1)?.role).not.toBe("assistant");
    expect(JSON.stringify(second.slice(0, first.length))).toBe(JSON.stringify(first));
  });

  it("leaves informational controls alone behind a kept answer", () => {
    const host = makeHost();
    const note = control("tool-context", "[TOOL CONTEXT] git loaded", false);
    deliverControlsToHistory(host, requestView(host), [note]);
    host.messages.push({ role: "assistant", content: "All done." });
    host.loop.output.turnCount = 2;

    expect(controlNeedsWrite(host, note)).toBe(false);
    deliverControlsToHistory(host, requestView(host), [note]);

    expect(host.messages.filter((m) => m.content === note.message.content)).toHaveLength(1);
  });

  it("renders a derived-context control the way history renders it next turn", () => {
    const host = makeHost();
    const sessionContext = control(
      "session-context",
      "## SESSION CONTEXT (harness)\n1 file(s) modified.",
      false
    );

    const served = deliverControlsToHistory(host, requestView(host), [sessionContext]);

    expect(served).toEqual(requestView(host));
    expect(served.at(-1)?.role).toBe("user");
  });

  it("writes a new copy when the content changes", () => {
    const host = makeHost();
    deliverControlsToHistory(host, requestView(host), [
      control("todos", "todos: 2 pending", false)
    ]);
    host.loop.output.turnCount = 2;
    deliverControlsToHistory(host, requestView(host), [
      control("todos", "todos: 1 pending", false)
    ]);

    expect(host.messages.slice(-2).map((m) => m.content)).toEqual([
      "todos: 2 pending",
      "todos: 1 pending"
    ]);
  });

  it("refreshes an unchanged commanding control, never an informational one", () => {
    const host = makeHost();
    const recovery = control("recovery", "[RECOVERY MODE: write] act now");
    const note = control("tool-context", "[TOOL CONTEXT] git loaded", false);
    deliverControlsToHistory(host, requestView(host), [recovery, note]);

    host.loop.output.turnCount = 1 + CONTROL_REFRESH_TURNS - 1;
    expect(deliverControlsToHistory(host, requestView(host), [recovery, note])).toHaveLength(
      requestView(host).length
    );

    host.loop.output.turnCount = 1 + CONTROL_REFRESH_TURNS;
    deliverControlsToHistory(host, requestView(host), [recovery, note]);
    expect(host.messages.filter((m) => m.content === recovery.message.content)).toHaveLength(2);
    expect(host.messages.filter((m) => m.content === note.message.content)).toHaveLength(1);
  });

  it("writes a control again after compaction dropped it from history", () => {
    const host = makeHost();
    const recovery = control("recovery", "[RECOVERY MODE: write] act now");
    deliverControlsToHistory(host, requestView(host), [recovery]);
    host.messages.splice(2);
    host.loop.output.turnCount = 2;

    deliverControlsToHistory(host, requestView(host), [recovery]);

    expect(host.messages.at(-1)?.content).toBe(recovery.message.content);
  });

  describe("steering telemetry", () => {
    /** Six tool-loop turns behind a large system prompt, each selecting the same controls. */
    const sixTurns = async (controls: readonly ServedControl[]) => {
      const host = makeHost();
      host.messages[0] = {
        role: "system",
        content: "You are Mokun. " + "skill body ".repeat(2000)
      };
      const traceRecorder = new ReplayTraceRecorder(path.join(makeTempDirSync(), "trace.jsonl"));
      Object.assign(host, { traceRecorder });
      host.submitInput.beginTrace("s1", undefined);
      for (let turn = 1; turn <= 6; turn++) {
        host.loop.output.turnCount = turn;
        toolStep(host, `call-${turn}`);
        deliverControlsToHistory(host, requestView(host), controls);
      }
      await traceRecorder.flush();
      return aggregateSubmitTelemetry(traceRecorder.getSubmitEvents());
    };

    it("counts no steering when no control was written, whatever the system prompt weighs", async () => {
      const summary = await sixTurns([]);
      expect(summary.steeringTokensWritten).toBe(0);
      expect(summary.contextTokensWritten).toBe(0);
      expect(summary.tailBytesWritten).toBe(0);
    });

    it("counts a control once, however many turns it stays in history", async () => {
      const nudge = control("verify", "[VERIFY] run the affected tests before you finish");
      const once = await sixTurns([nudge]);
      expect(once.steeringTokensWritten).toBeGreaterThan(0);
      expect(once.tailBytesWritten).toBe(Buffer.byteLength(String(nudge.message.content)));
      expect(once.contextTokensWritten).toBe(0);
    });

    it("books derived context apart from steering", async () => {
      const context = control("repo-context-map", "## REPO CONTEXT MAP\nsrc/a.ts", false);
      const summary = await sixTurns([context]);
      expect(summary.steeringTokensWritten).toBe(0);
      expect(summary.contextTokensWritten).toBeGreaterThan(0);
    });
  });

  describe("across submits", () => {
    const canaried = (canary: string, body: string) => `<!--mokun-cx:${canary}-->\n${body}`;

    it("does not rewrite an unchanged informational control that only got a new canary", () => {
      const host = makeHost();
      const body = "[TOOL CONTEXT]\nloaded: notes";
      deliverControlsToHistory(host, host.messages, [
        control("tool-context", canaried("aaa-1", body), false)
      ]);
      const length = host.messages.length;
      host.controlDeliveries.clear();
      deliverControlsToHistory(host, host.messages, [
        control("tool-context", canaried("bbb-2", body), false)
      ]);
      expect(host.messages).toHaveLength(length);
    });

    it("writes an informational control again when its body changed", () => {
      const host = makeHost();
      deliverControlsToHistory(host, host.messages, [
        control("tool-context", canaried("aaa-1", "[TOOL CONTEXT]\nloaded: notes"), false)
      ]);
      const length = host.messages.length;
      host.controlDeliveries.clear();
      deliverControlsToHistory(host, host.messages, [
        control("tool-context", canaried("bbb-2", "[TOOL CONTEXT]\nloaded: notes, mail"), false)
      ]);
      expect(host.messages).toHaveLength(length + 1);
    });

    it("keeps writing a commanding control per submit", () => {
      const host = makeHost();
      const body = "[VERIFY] run the tests";
      deliverControlsToHistory(host, host.messages, [control("verify", canaried("aaa-1", body))]);
      const length = host.messages.length;
      host.controlDeliveries.clear();
      deliverControlsToHistory(host, host.messages, [control("verify", canaried("bbb-2", body))]);
      expect(host.messages).toHaveLength(length + 1);
    });
  });
});
