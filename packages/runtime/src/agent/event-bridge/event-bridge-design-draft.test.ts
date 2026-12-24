import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { bindDesignDraft, DesignPageDraft } from "../../design/design-page-draft.js";
import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;
  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }
  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }
}

const REF = "artifacts/studio/studio.html";
const PAGE = [
  "<!doctype html><html><head><title>Studio</title></head>",
  "<body><h1>Studio Nord</h1><p>Pottery classes.</p><section><h2>Classes</h2>",
  "<ul><li>Beginners</li><li>Glazing</li></ul></section></body></html>"
].join("");
const ARGS = JSON.stringify({ path: REF, content: PAGE });

function harness(design: boolean) {
  const clock = { at: 10_000 };
  const store = new AgentStore({ messages: [] });
  const orchestrator = new FakeOrchestrator();
  const bridge = new AgentEventBridge(
    orchestrator as never,
    store,
    0,
    {},
    undefined,
    undefined,
    null
  );
  const draft = design
    ? new DesignPageDraft({ chatRoot: makeTempDirSync("bridge-draft-"), now: () => clock.at })
    : null;
  bindDesignDraft(store, draft);
  bridge.designDraft = draft;
  bridge.attach();
  orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
  const stream = (chars: number) =>
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      toolCalls: [
        {
          id: "call-1",
          type: "function",
          function: { name: "workspace_create", arguments: ARGS.slice(0, chars) }
        }
      ]
    });
  const step = () =>
    store.getState().liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-1");
  return { store, orchestrator, bridge, draft, clock, stream, step };
}

describe("design page draft on the live rail", () => {
  it("rides the streaming write step from the first visible content until the call completes", () => {
    const { orchestrator, draft, clock, stream, step } = harness(true);
    stream(ARGS.indexOf("<body>"));
    const early = step()?.designDraft;
    expect(early).toMatchObject({ ref: REF, revision: 0, visible: false });
    expect(early?.chars).toBeGreaterThan(0);

    // Unchanged state republishes nothing; a longer source does, throttled.
    stream(ARGS.indexOf("<body>") + 2);
    expect(step()?.designDraft).toBe(early);
    clock.at += 800;
    stream(ARGS.indexOf("<body>") + 3);
    expect(step()?.designDraft?.chars).toBe((early?.chars ?? 0) + 3);
    expect(step()?.designDraft?.revision).toBe(0);

    clock.at += 800;
    stream(ARGS.indexOf("Pottery"));
    expect(step()?.designDraft).toMatchObject({ ref: REF, revision: 1, visible: true });
    expect(step()?.designDraft?.startedAt).toBe(early?.startedAt);
    expect(draft?.html(REF)).toContain("Studio Nord");

    clock.at += 800;
    stream(ARGS.indexOf("Glazing"));
    expect(step()?.designDraft?.revision).toBe(2);
    expect(draft?.html(REF)).toContain("Beginners");
    expect(draft?.source(REF)).toContain("Beginners");

    // Between rebuilds the step keeps the last published draft.
    stream(ARGS.length);
    expect(step()?.designDraft?.revision).toBe(2);

    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_create",
      toolCallId: "call-1",
      arguments: ARGS
    });
    expect(step()?.designDraft).toBeUndefined();
    expect(draft?.html(REF)).toBeNull();
  });

  it("is gone with a stopped or discarded write", () => {
    const ends = [
      ({ bridge }: ReturnType<typeof harness>) => {
        bridge.cancelInFlightTools();
        bridge.settleStoppedTurn();
      },
      ({ orchestrator }: ReturnType<typeof harness>) =>
        orchestrator.emit({ type: "turn_discarded", orchestratorId: "main", reason: "cut" })
    ];
    for (const end of ends) {
      const opened = harness(true);
      const { draft, clock, stream, step } = opened;
      clock.at += 800;
      stream(ARGS.indexOf("Glazing"));
      expect(step()?.designDraft).toBeDefined();
      end(opened);
      expect(step()?.designDraft).toBeUndefined();
      expect(draft?.html(REF)).toBeNull();
    }
  });

  it("is absent outside a design chat", () => {
    const { clock, stream, step } = harness(false);
    clock.at += 800;
    stream(ARGS.indexOf("Glazing"));
    expect(step()).toBeDefined();
    expect(step()?.designDraft).toBeUndefined();
  });

  it("leaves no draft on the finished step", () => {
    const { orchestrator, clock, stream, step } = harness(true);
    clock.at += 800;
    stream(ARGS.indexOf("Glazing"));
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_create",
      toolCallId: "call-1",
      arguments: ARGS
    });
    expect(Object.keys(step() ?? {})).not.toContain("designDraft");
  });
});
