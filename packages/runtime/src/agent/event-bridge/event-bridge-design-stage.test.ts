import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { attachEventBridge, type BridgeHost } from "../composer/send-composer-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";
import { applyLiveTurnDelta, diffLiveTurnPresentation } from "../../ipc/live-turn-delta.js";
import type { LiveTurnPresentation } from "../../contracts/presentation-types.js";
import { CHAT_PROJECT_MANIFEST } from "../../workspace/chat-session-layout.js";
import type { AgentEventBridge } from "./agent-event-bridge.js";

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;
  readonly submitInput = {};
  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }
  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }
}

const PAGE = "artifacts/studio/studio.html";
const HTML = "<!doctype html><title>Studio</title><body><h1>Studio Nord</h1></body>";

/** A chat of a project folder; `design` says the project is a Design project. */
function harness(options: { design: boolean; existingPage?: boolean }) {
  const project = makeTempDirSync("design-stage-bridge-");
  fs.writeFileSync(
    path.join(project, CHAT_PROJECT_MANIFEST),
    JSON.stringify(options.design ? { design: { outputType: "website" } } : {})
  );
  const chat = path.join(project, "chats", "11111111-2222-4333-8444-555555555555");
  fs.mkdirSync(path.join(chat, "artifacts", "studio"), { recursive: true });
  if (options.existingPage) fs.writeFileSync(path.join(chat, PAGE), HTML);
  const store = new AgentStore({ messages: [] });
  const orchestrator = new FakeOrchestrator();
  let bridge: AgentEventBridge | undefined;
  const host = {
    store,
    deps: { workspaceRoot: chat, sessionsDir: null },
    getEventBridge: () => bridge,
    setEventBridge: (next: AgentEventBridge) => (bridge = next)
  } as unknown as BridgeHost;
  attachEventBridge(host, orchestrator as never, 0, true, 0, []);
  store.applyUserMessage("A page for the studio");
  orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
  const call = (toolCallId: string, toolName: string, args: Record<string, unknown>) =>
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName,
      toolCallId,
      arguments: JSON.stringify(args)
    });
  const live = () => store.getState().liveTurnPresentation;
  return { store, orchestrator, bridge: bridge!, call, live };
}

/** What a client holds after applying the delta of each change. */
function client() {
  let server: LiveTurnPresentation | null = null;
  let held: LiveTurnPresentation | null = null;
  return (next: LiveTurnPresentation | null) => {
    const diff = diffLiveTurnPresentation(server, next);
    server = next;
    if (diff.kind === "clear") held = null;
    else if (diff.kind === "full") held = diff.presentation;
    else if (diff.kind === "delta") held = applyLiveTurnDelta(held, diff.delta);
    return held;
  };
}

describe("design step on the live rail", () => {
  it("reaches a client by deltas and is gone once the turn ends", () => {
    const { store, orchestrator, bridge, call, live } = harness({ design: true });
    const apply = client();
    call("c1", "workspace_list", { path: "." });
    expect(apply(live())?.designStage).toEqual({ stage: "prepare", change: false });
    call("c2", "workspace_create", { path: PAGE, content: HTML });
    expect(apply(live())?.designStage).toEqual({ stage: "write", change: false });
    call("c3", "workspace_browser_verify", { html_path: PAGE });
    expect(apply(live())?.designStage).toEqual({ stage: "check", change: false });
    call("c4", "workspace_replace", { path: PAGE });
    expect(apply(live())?.designStage).toEqual({ stage: "check", change: false });

    orchestrator.emit({ type: "turn_ended", orchestratorId: "main", content: "Done." });
    bridge.finalizeUserTurnPresentation();
    expect(apply(live())).toBeNull();
    const stored = store.getState().messages.findLast((message) => message.turnPresentation);
    expect(stored?.turnPresentation?.steps.length).toBeGreaterThan(0);
    expect(JSON.stringify(store.getState().messages)).not.toContain("designStage");
  });

  it("keeps the step across a steered message", () => {
    const { store, orchestrator, bridge, call, live } = harness({ design: true });
    call("c1", "workspace_create", { path: PAGE, content: HTML });
    orchestrator.emit({ type: "turn_ended", orchestratorId: "main", content: "Writing it." });
    const finished = bridge.splitLiveTurnBeforeSteer();
    expect(finished?.turnPresentation.designStage).toBeUndefined();
    store.applyUserMessage("Make it warmer");
    call("c2", "workspace_read", { path: PAGE });
    expect(live()?.designStage).toEqual({ stage: "write", change: false });
  });

  it("shows nothing while a design with a page only answers, and says change when it writes", () => {
    const { call, live } = harness({ design: true, existingPage: true });
    call("c1", "workspace_read", { path: PAGE });
    expect(live()?.steps.length).toBeGreaterThan(0);
    expect(live()?.designStage).toBeUndefined();
    call("c2", "workspace_replace", { path: PAGE });
    expect(live()?.designStage).toEqual({ stage: "write", change: true });
  });

  it("is absent outside design projects", () => {
    const { call, live } = harness({ design: false });
    call("c1", "workspace_create", { path: PAGE, content: HTML });
    expect(live()?.designStage).toBeUndefined();
  });
});
