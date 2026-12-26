import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../contracts/store-message.js";
import type { LiveTurnPresentation } from "../contracts/presentation-types.js";
import {
  MAX_CHAT_TEXT_WIRE_BYTES,
  MAX_MESSAGE_REASONING_WIRE_CHARS,
  MAX_PRESENTATION_ARGS_PREVIEW_CHARS,
  MAX_STEP_ARGS_PREVIEW_CHARS,
  MAX_STEP_REASONING_PREVIEW_CHARS,
  MAX_TOOL_TEXT_WIRE_CHARS,
  IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET,
  TurnFidelityPlane,
  projectMessagesLightUncached
} from "./turn-fidelity-plane.js";
import {
  findTurnInMessages,
  findTurnInSession,
  findMessageReasoningInMessages
} from "./turn-fidelity-details.js";

function toolCall(id: string, name: string, args: string) {
  return { id, type: "function" as const, function: { name, arguments: args } };
}

function step(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "step_1",
    kind: "tool" as const,
    phase: "completed" as const,
    title: "Edited",
    summary: "src/a.ts",
    icon: "write" as const,
    ...overrides
  };
}

function turnPresentation(turnId: string, steps: unknown[]): LiveTurnPresentation {
  return {
    turnId,
    steps: steps as LiveTurnPresentation["steps"],
    startedAt: 1000,
    collapseSummary: "Edited 1 file",
    filesChanged: {
      files: [{ path: "src/a.ts", displayName: "a.ts", additions: 3, deletions: 1 }],
      totalAdditions: 3,
      totalDeletions: 1
    }
  };
}

function message(overrides: Partial<Record<string, unknown>> = {}): StoreMessage {
  return {
    id: "msg_1",
    order: 1,
    role: "assistant",
    text: "hello",
    reasoning: undefined,
    createdAt: 1000,
    ...overrides
  } as StoreMessage;
}

describe("Turn-Fidelity Plane — light projection", () => {
  it("keeps an MCP App binding on the wire but drops its preserved result", () => {
    const binding = { serverId: "weather", toolName: "show", resourceUri: "ui://weather/view" };
    const tool = message({
      role: "tool",
      text: "Sunny",
      toolCallId: "call-1",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "show",
        summary: "show",
        icon: "mcp",
        mcpApp: { ...binding, result: { content: [{ type: "text", text: "Sunny" }] } }
      }
    });
    const [light] = projectMessagesLightUncached([tool]);
    expect(light!.presentation!.mcpApp).toEqual(binding);
    expect(tool.presentation!.mcpApp!.result).toBeDefined();
  });

  it("keeps a short result body's phrase and drops it with a cut body", () => {
    const body = { key: "result.matches", args: { count: 3 } };
    const presentation = {
      kind: "tool",
      phase: "completed",
      title: "Searched",
      summary: "",
      icon: "search",
      phrases: { title: { key: "searched" }, body }
    };
    const short = message({ role: "tool", text: "3 matches", presentation });
    const long = message({
      role: "tool",
      text: "x".repeat(MAX_TOOL_TEXT_WIRE_CHARS + 20),
      presentation
    });
    const [lightShort, lightLong] = projectMessagesLightUncached([short, long]);
    expect(lightShort!.presentation!.phrases).toEqual({ title: { key: "searched" }, body });
    expect(lightLong!.textDeferred).toBe(true);
    expect(lightLong!.presentation!.phrases).toEqual({ title: { key: "searched" } });
    expect(long.presentation!.phrases!.body).toEqual(body);
  });

  it("strips tool call arguments (UI reads only name/count)", () => {
    const msg = message({
      role: "tool",
      toolName: "workspace_edit",
      toolCallId: "call_1",
      toolCalls: [
        toolCall("call_1", "workspace_edit", '{"path":"src/a.ts","content":"..."}'),
        toolCall("call_2", "web_fetch", "")
      ]
    });
    const light = projectMessagesLightUncached([msg])[0]!;

    expect(light.toolCalls![0]!.function.arguments).toBe("");
    expect(msg.toolCalls![0]!.function.arguments).toBe('{"path":"src/a.ts","content":"..."}');
  });

  it("caps step reasoning and marks bodiesDeferred for expand fetch", () => {
    const longThinking = "t".repeat(MAX_STEP_REASONING_PREVIEW_CHARS + 500);
    const tp = turnPresentation("turn_1", [
      step({
        id: "think",
        kind: "thinking",
        title: "Thinking",
        reasoning: longThinking,
        thinkingDurationMs: 4000
      }),
      step({ id: "s2", command: "npm test", additions: 3, deletions: 1 })
    ]);
    const light = projectMessagesLightUncached([message({ turnPresentation: tp })])[0]!;

    expect(light.turnPresentation!.bodiesDeferred).toBe(true);
    expect(light.turnPresentation!.steps[0]!.reasoning!.length).toBe(
      MAX_STEP_REASONING_PREVIEW_CHARS
    );
    // Rail scalars survive.
    expect(light.turnPresentation!.steps[0]!.thinkingDurationMs).toBe(4000);
    expect(light.turnPresentation!.steps[1]!.command).toBe("npm test");
    expect(light.turnPresentation!.collapseSummary).toBe("Edited 1 file");
    expect(light.turnPresentation!.filesChanged!.totalAdditions).toBe(3);
    // Store original untouched.
    expect(tp.steps[0]!.reasoning!.length).toBe(longThinking.length);
    expect(tp.bodiesDeferred).toBeUndefined();
  });

  it("caps per-step argsPreview but keeps the rail fields verbatim", () => {
    const long = "x".repeat(2048);
    const tp = turnPresentation("turn_1", [
      step({ id: "s1", argsPreview: long }),
      step({ id: "s2", argsPreview: "short" })
    ]);
    const light = projectMessagesLightUncached([message({ turnPresentation: tp })])[0]!;

    expect(light.turnPresentation!.bodiesDeferred).toBe(true);
    expect(light.turnPresentation!.steps[0]!.argsPreview!.length).toBe(MAX_STEP_ARGS_PREVIEW_CHARS);
    expect(light.turnPresentation!.steps[1]!.argsPreview).toBe("short");
  });

  it("drops the never-populated step diff field and marks deferred", () => {
    const tp = turnPresentation("turn_1", [step({ id: "s1", diff: "unified diff body" })]);
    const light = projectMessagesLightUncached([message({ turnPresentation: tp })])[0]!;

    expect(light.turnPresentation!.steps[0]!.diff).toBeUndefined();
    expect(light.turnPresentation!.bodiesDeferred).toBe(true);
  });

  it("caps message.reasoning for all assistants and marks reasoningDeferred", () => {
    const huge = "r".repeat(MAX_MESSAGE_REASONING_WIRE_CHARS + 5000);
    const tp = turnPresentation("turn_1", [step()]);
    const withTp = projectMessagesLightUncached([
      message({ reasoning: huge, turnPresentation: tp })
    ])[0]!;
    expect(withTp.reasoning!.length).toBe(MAX_MESSAGE_REASONING_WIRE_CHARS);
    expect(withTp.reasoningDeferred).toBe(true);

    const withoutTp = projectMessagesLightUncached([message({ reasoning: huge })])[0]!;
    expect(withoutTp.reasoning!.length).toBe(MAX_MESSAGE_REASONING_WIRE_CHARS);
    expect(withoutTp.reasoningDeferred).toBe(true);
  });

  it("caps presentation.argsPreview", () => {
    const long = "a".repeat(MAX_PRESENTATION_ARGS_PREVIEW_CHARS + 100);
    const light = projectMessagesLightUncached([
      message({
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "Edited",
          summary: "a.ts",
          icon: "write",
          argsPreview: long
        }
      })
    ])[0]!;
    expect(light.presentation!.argsPreview!.length).toBe(MAX_PRESENTATION_ARGS_PREVIEW_CHARS);
  });

  it("leaves small/render-critical messages reference-identical (no churn)", () => {
    const user = message({ role: "user", text: "hi", toolCalls: undefined });
    const tp = turnPresentation("turn_1", [step({ id: "s1", argsPreview: "small" })]);
    const assistant = message({ id: "msg_2", turnPresentation: tp });
    const [lightUser, lightAssistant] = projectMessagesLightUncached([user, assistant]);

    expect(lightUser).toBe(user);
    expect(lightAssistant).toBe(assistant);
  });
});

describe("Turn-Fidelity Plane — identity-stable memo (patch semantics)", () => {
  it("returns the same projected array while the source doesn't mutate", () => {
    const plane = new TurnFidelityPlane();
    const messages = [message({ toolCalls: [toolCall("c", "shell_exec", "npm test")] })];

    const first = plane.projectMessagesLight(messages);
    const second = plane.projectMessagesLight(messages);

    expect(second).toBe(first);
  });

  it("reuses projected row identity across store array replacements (append class)", () => {
    const plane = new TurnFidelityPlane();
    const a = message({
      id: "a",
      order: 1,
      role: "assistant",
      toolCalls: [toolCall("c1", "workspace_create", '{"path":"a.ts"}')]
    });
    const b = message({
      id: "b",
      order: 2,
      role: "assistant",
      toolCalls: [toolCall("c2", "workspace_create", '{"path":"b.ts"}')]
    });

    const first = plane.projectMessagesLight([a]);
    const second = plane.projectMessagesLight([a, b]);

    // New array after append, but prior projected row must stay reference-equal
    // or diffMessagesDelta will upsert the whole viewport every flush.
    expect(second).not.toBe(first);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).not.toBe(b);
    expect(second[1]!.id).toBe("b");
  });

  it("keeps create-streak appends under the messagesDelta upsert cap", async () => {
    const { diffMessagesDelta, MAX_MESSAGE_DELTA_UPSERTS } = await import("./messages-delta.js");
    const plane = new TurnFidelityPlane();
    const rows: StoreMessage[] = [];
    let previous = plane.projectMessagesLight(rows);

    for (let i = 0; i < MAX_MESSAGE_DELTA_UPSERTS + 40; i++) {
      rows.push(
        message({
          id: `m${i}`,
          order: i + 1,
          role: "assistant",
          toolCalls: [toolCall(`c${i}`, "workspace_create", `{"path":"f${i}.ts"}`)]
        })
      );
      // Store replaces the array reference on every append while keeping prior row objects.
      const next = plane.projectMessagesLight([...rows]);
      const delta = diffMessagesDelta(previous, next);
      expect(delta).not.toBeNull();
      expect(delta!.upsert.length).toBeLessThanOrEqual(2);
      expect(delta!.upsert.some((row) => (row as StoreMessage).id === `m${i}`)).toBe(true);
      previous = next;
    }
  });
});

describe("Turn-Fidelity Plane — oversized chat rows", () => {
  const huge = (unit: string) => unit.repeat(Math.ceil(1_500_000 / Buffer.byteLength(unit)));

  it.each(["assistant", "user"] as const)(
    "defers a 1.5 MB %s body behind a bounded preview",
    (role) => {
      const body = huge("Zeile mit Inhalt. ");
      const light = projectMessagesLightUncached([message({ role, text: body })])[0]!;
      expect(Buffer.byteLength(light.text)).toBeLessThanOrEqual(MAX_CHAT_TEXT_WIRE_BYTES);
      expect(light.text.length).toBeGreaterThan(0);
      expect(body.startsWith(light.text)).toBe(true);
      expect(light.textDeferred).toBe(true);
      expect(Buffer.byteLength(JSON.stringify(light))).toBeLessThan(
        IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET / 16
      );
    }
  );

  it("measures bytes, so a CJK body is bounded as tightly as a Latin one", () => {
    const light = projectMessagesLightUncached([message({ text: huge("日本語のテキスト") })])[0]!;
    expect(Buffer.byteLength(light.text)).toBeLessThanOrEqual(MAX_CHAT_TEXT_WIRE_BYTES);
    expect(light.textDeferred).toBe(true);
  });

  it("keeps a body at the cap whole and the row identical", () => {
    const row = message({ text: "x".repeat(MAX_CHAT_TEXT_WIRE_BYTES) });
    const [light] = projectMessagesLightUncached([row]);
    expect(light).toBe(row);
  });

  it("serves the full body of a deferred row through fetchMessageDetails", () => {
    const body = huge("abc ");
    const row = message({ id: "big", text: body });
    const details = findMessageReasoningInMessages([row], "big");
    expect(details?.text).toBe(body);
  });

  it("leaves the model-facing tool body off the wire but in the details", () => {
    const modelText = "m".repeat(90_000);
    const row = message({ role: "tool", id: "t1", text: "short", modelText });
    const [light] = projectMessagesLightUncached([row]);
    expect("modelText" in light!).toBe(false);
    expect(findMessageReasoningInMessages([row], "t1")?.text).toBe(modelText);
  });

  it("projects the row once per source object in the live plane", () => {
    const plane = new TurnFidelityPlane();
    const row = message({ text: huge("q") });
    const first = plane.projectMessagesLight([row])[0]!;
    expect(plane.projectMessagesLight([row, message({ id: "msg_2" })])[0]).toBe(first);
  });
});

describe("Turn-Fidelity Plane — live rail projection", () => {
  it("caps episode reasoning and reuses the projected step across wrappers", async () => {
    const { diffLiveTurnPresentation } = await import("./live-turn-delta.js");
    const plane = new TurnFidelityPlane();
    const heavy = "r".repeat(50_000);
    const stable = step({ id: "think_0", kind: "thinking", reasoning: heavy });
    const turn = turnPresentation("turn_live", [stable]);
    const first = plane.projectLiveTurnLight(turn);
    const again = plane.projectLiveTurnLight({
      ...turn,
      steps: [stable]
    });

    expect(first).not.toBeNull();
    expect(first!.bodiesDeferred).toBe(true);
    expect(first!.steps[0]!.reasoning).toHaveLength(MAX_STEP_REASONING_PREVIEW_CHARS);
    expect(again!.steps[0]).toBe(first!.steps[0]);
    expect(turn.steps[0]!.reasoning).toBe(heavy);

    const added = step({ id: "think_1", kind: "thinking", reasoning: heavy });
    const grown = plane.projectLiveTurnLight({
      ...turn,
      steps: [stable, added]
    });
    const delta = diffLiveTurnPresentation(first, grown);
    expect(delta.kind).toBe("delta");
    if (delta.kind === "delta") {
      expect(delta.delta.upsertSteps.map((row) => row.id)).toEqual(["think_1"]);
    }
  });

  it("keeps a long tool-loop rail inside the websocket frame budget", () => {
    const plane = new TurnFidelityPlane();
    const steps = Array.from({ length: 169 }, (_, index) =>
      step({
        id: `think_${index}`,
        kind: "thinking",
        reasoning: "r".repeat(50_000)
      })
    );
    const light = plane.projectLiveTurnLight(turnPresentation("turn_live", steps));
    expect(light).not.toBeNull();
    expect(Buffer.byteLength(JSON.stringify(light))).toBeLessThan(
      IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET
    );
  });
});

describe("Turn-Fidelity Plane — heavy retrieval", () => {
  it("findTurnInMessages returns full bodies without bodiesDeferred", () => {
    const long = "t".repeat(5000);
    const tp = turnPresentation("turn_42", [
      step({ id: "think", kind: "thinking", reasoning: long })
    ]);
    const messages = [message({ id: "a1", turnPresentation: tp })];
    // Project first so store-shaped light wouldn't have full — retrieval reads store.
    const found = findTurnInMessages(messages, "turn_42");

    expect(found).not.toBeNull();
    expect(found!.assistantMessageId).toBe("a1");
    expect(found!.turnPresentation.steps[0]!.reasoning).toBe(long);
    expect(found!.turnPresentation.bodiesDeferred).toBeUndefined();
  });

  it("findMessageReasoningInMessages returns full store bodies", () => {
    const long = "r".repeat(9000);
    const text = "tool output ".repeat(200);
    const messages = [message({ id: "a9", reasoning: long, text, role: "tool" })];
    const found = findMessageReasoningInMessages(messages, "a9");
    expect(found).toEqual({ messageId: "a9", reasoning: long, text });
    expect(findMessageReasoningInMessages(messages, "missing")).toBeNull();
  });

  it("strips presentation.diff on light wire and restores it via heavy message fetch", () => {
    const diff = ["--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,1 +1,1 @@", "-old", "+new"].join("\n");
    const messages = [
      message({
        id: "t1",
        role: "tool",
        toolName: "workspace_edit",
        text: "✓ Edited src/a.ts (+1/-1)",
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "Edited",
          summary: "src/a.ts",
          icon: "write",
          additions: 1,
          deletions: 1,
          diff
        }
      })
    ];
    const light = projectMessagesLightUncached(messages)[0]!;
    expect(light.presentation?.diff).toBeUndefined();
    expect(messages[0]!.presentation!.diff).toBe(diff);

    const heavy = findMessageReasoningInMessages(messages, "t1");
    expect(heavy?.diff).toBe(diff);
    expect(heavy?.text).toBe("✓ Edited src/a.ts (+1/-1)");
  });

  it("caps tool text and marks textDeferred", () => {
    const huge = "x".repeat(MAX_TOOL_TEXT_WIRE_CHARS + 1000);
    const light = projectMessagesLightUncached([
      message({ role: "tool", toolName: "workspace_edit", text: huge })
    ])[0]!;
    expect(light.text.length).toBe(MAX_TOOL_TEXT_WIRE_CHARS);
    expect(light.textDeferred).toBe(true);
  });

  it("returns null for unknown/missing turnId", () => {
    expect(findTurnInMessages([], "turn_1")).toBeNull();
    expect(findTurnInMessages([message()], "turn_1")).toBeNull();
  });

  it("findTurnInSession reads the turn straight from a persisted record", () => {
    const tp = turnPresentation("turn_7", [step()]);
    const session = {
      messages: [
        { role: "user", text: "hi", createdAt: 1 },
        { role: "assistant", id: "persisted-a1", text: "done", createdAt: 2, turnPresentation: tp }
      ]
    } as never;

    const found = findTurnInSession(session, "turn_7");
    expect(found).not.toBeNull();
    expect(found!.assistantMessageId).toBe("persisted-a1");
    expect(found!.turnPresentation.turnId).toBe("turn_7");
  });
});
