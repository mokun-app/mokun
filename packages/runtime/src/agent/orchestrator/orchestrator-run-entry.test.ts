import { describe, expect, it } from "vitest";

import { beginUserMessageRun, type RunEntryHost } from "./orchestrator-run-entry.js";
import type { RunControlEntry } from "./phases/run-control-types.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { RunHandleState } from "./host-run-state.js";
import { SubmitInputState } from "./host-submit-input-state.js";

function runHandles(loopCtx: LoopTurnContext, canary: string): RunHandleState {
  const run = new RunHandleState();
  run.beginControls(canary);
  run.attachLoopCtx(loopCtx);
  return run;
}

const DOC_CONTEXT_BODY = [
  "[DOC_CONTEXT]",
  "The user attached the following document(s) for this turn.",
  '<document filename="big.docx" path="uploads/chat/big.docx" chars="24000">',
  "x".repeat(24_000),
  "</document>"
].join("\n");

const makeHost = () => {
  const messages: ProviderMessage[] = [];
  const host = {
    activeRunControls: new Map<string, RunControlEntry>(),
    controlDeliveries: new Map(),
    run: runHandles(new LoopTurnContext(), "cx-test-canary"),
    submitInput: new SubmitInputState(),
    setStatus: () => {},
    history: {
      restoreShrunkPayloadHistory: () => {},
      clearPendingAttachments: () => {},
      addAttachments: () => {},
      addMessage: (message: ProviderMessage) => messages.push(message),
      getHistory: () => messages
    }
  } as unknown as RunEntryHost & {
    history: { getHistory(): ProviderMessage[] };
  };
  return { host, messages };
};

describe("beginUserMessageRun — DOC_CONTEXT history commit", () => {
  it("commits full-text DOC_CONTEXT to history as user evidence, before the tail is seeded", () => {
    const { host, messages } = makeHost();
    beginUserMessageRun(host, "Kritische Analyse bitte", undefined, [
      { role: "system", content: "harness ctx" },
      { role: "user", content: DOC_CONTEXT_BODY }
    ]);
    const committed = messages.find((message) => String(message.content).includes("[DOC_CONTEXT]"));
    expect(committed?.role).toBe("user");
    expect(String(committed?.content)).toContain("x".repeat(100));
    // Tail seeded AFTER commit — the DOC_CONTEXT control must not be re-minted
    // into the ephemeral tail where the 2 kB clamp deferred it (sessions
    // 4a45c6c5 / 4e59e06a). context:N keys stay submit-internal; only the
    // absence of the document body in the tail is the contract here.
    const tailContents = [...host.activeRunControls.values()].map((entry) =>
      String(entry.message.content)
    );
    expect(tailContents.some((content) => content.includes("[DOC_CONTEXT]"))).toBe(false);
    // Regular context message still rides the tail.
    const tail = [...host.activeRunControls.values()].map((entry) => String(entry.message.content));
    expect(tail.some((content) => content.includes("harness ctx"))).toBe(true);
    // The user message itself lands after the committed evidence.
    expect(messages.at(-1)?.role).toBe("user");
  });

  it("dedups an unchanged re-attach (append-once, no cumulative snapshot)", () => {
    const { host, messages } = makeHost();
    const contextMessages = [{ role: "user" as const, content: DOC_CONTEXT_BODY }];
    beginUserMessageRun(host, "again please", undefined, contextMessages);
    const countAfterFirst = messages.filter((message) =>
      String(message.content).includes("[DOC_CONTEXT]")
    ).length;
    beginUserMessageRun(host, "and again", undefined, contextMessages);
    const countAfterSecond = messages.filter((message) =>
      String(message.content).includes("[DOC_CONTEXT]")
    ).length;
    expect(countAfterFirst).toBe(1);
    expect(countAfterSecond).toBe(1);
  });

  it("leaves history untouched when no DOC_CONTEXT is present", () => {
    const { host, messages } = makeHost();
    beginUserMessageRun(host, "plain message", undefined, [
      { role: "system", content: "harness ctx" }
    ]);
    expect(messages.some((message) => String(message.content).includes("[DOC_CONTEXT]"))).toBe(
      false
    );
    // Only the user message went to history; harness ctx stays in the tail.
    expect(messages.map((message) => message.role)).toEqual(["user"]);
  });
});

describe("beginUserMessageRun — composer command", () => {
  const typedCommand = "[MOKUN COMPOSER COMMAND]\nCommand: /whiteboard (Whiteboard)";
  const harnessContext = "[HARNESS CONTEXT]\nNot from the user.";

  it("commits a user-invoked command to history as user voice, before the user message", () => {
    const { host, messages } = makeHost();
    beginUserMessageRun(host, "zum thema change management", undefined, [
      { role: "user", content: typedCommand }
    ]);
    expect(messages).toEqual([
      { role: "user", content: typedCommand },
      { role: "user", content: "zum thema change management" }
    ]);
    const tail = [...host.activeRunControls.values()].map((entry) => String(entry.message.content));
    expect(tail.some((content) => content.includes("COMPOSER COMMAND"))).toBe(false);
  });

  it("keeps harness context on the tail (not user evidence)", () => {
    const { host, messages } = makeHost();
    beginUserMessageRun(host, "bau ein whiteboard", undefined, [
      { role: "system", content: harnessContext }
    ]);
    expect(messages.map((message) => message.content)).toEqual(["bau ein whiteboard"]);
    const tail = [...host.activeRunControls.values()].map((entry) => String(entry.message.content));
    expect(tail.some((content) => content.includes("[HARNESS CONTEXT]"))).toBe(true);
  });
});

describe("beginUserMessageRun — skill argument binding", () => {
  const binding = (args: string) =>
    `[SKILL ARGUMENTS]\nSkill deploy invoked with arguments: $ARGUMENTS = «${args}»`;

  it("commits the binding to history (survives follow-up submits), not the tail", () => {
    const { host, messages } = makeHost();
    beginUserMessageRun(host, "/deploy api", undefined, [
      { role: "user", content: binding("api") }
    ]);
    expect(messages.map((message) => message.content)).toEqual([binding("api"), "/deploy api"]);
    const tail = [...host.activeRunControls.values()].map((entry) => String(entry.message.content));
    expect(tail.some((content) => content.includes("[SKILL ARGUMENTS]"))).toBe(false);
  });

  it("re-appends a repeated binding so the newest invocation always wins", () => {
    const { host, messages } = makeHost();
    for (const args of ["a", "b", "a"]) {
      beginUserMessageRun(host, "run", undefined, [{ role: "user", content: binding(args) }]);
    }
    const bindings = messages.filter((message) => String(message.content).startsWith("[SKILL"));
    expect(bindings.map((message) => message.content)).toEqual([
      binding("a"),
      binding("b"),
      binding("a")
    ]);
  });
});
