import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { bindDesignDraft, DesignPageDraft } from "../../design/design-page-draft.js";
import { designDraftHtmlOf, serveDesignViewRequest } from "../../ipc/artifact-design-view.js";
import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";
import type { SubAgentProgress } from "../sub-agent/types.js";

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

const SESSION = "chat-1";
const PAGE = [
  "<!doctype html><html><head><title>Studio</title></head>",
  "<body><h1>Studio Nord</h1><p>Pottery classes.</p><section><h2>Classes</h2>",
  "<ul><li>Beginners</li><li>Glazing</li></ul></section></body></html>"
].join("");
const refOf = (axis: string) => `artifacts/studio/studio-${axis}.html`;
const argsOf = (ref: string) => JSON.stringify({ path: ref, content: PAGE });

function harness() {
  const clock = { at: 10_000 };
  const root = makeTempDirSync("bridge-child-draft-");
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
  const draft = new DesignPageDraft({ chatRoot: root, now: () => clock.at });
  bindDesignDraft(store, draft);
  bridge.designDraft = draft;
  bridge.attach();
  orchestrator.emit({ type: "turn_started", orchestratorId: "main" });

  const child = (childId: string) => {
    const base = { orchestratorId: "main", childId, childName: childId };
    orchestrator.emit({
      ...base,
      type: "child_added",
      agentType: "general",
      goal: `Direction ${childId}`
    });
    const progress = (event: SubAgentProgress) =>
      orchestrator.emit({ ...base, type: "child_progress", progress: event });
    return {
      progress,
      stream: (callId: string, ref: string, chars: number, cwd?: string) =>
        progress({
          kind: "tool_streaming",
          toolCallId: callId,
          toolName: "workspace_create",
          argumentsJson: argsOf(ref).slice(0, chars),
          ...(cwd ? { cwd } : {})
        }),
      turn: () => progress({ kind: "turn", turn: 1, toolNames: ["workspace_create"] }),
      finish: () => orchestrator.emit({ ...base, type: "child_finished", outcome: "completed" })
    };
  };
  const step = (childId: string, callId: string) =>
    store
      .getState()
      .messages.find((m) => m.subAgentRun?.agentId === childId)
      ?.subAgentRun?.steps.find((s) => s.id === callId);
  const settleRail = () => bridge.syncLiveTurnPresentation();
  return { root, store, orchestrator, bridge, draft, clock, child, step, settleRail };
}

const VISIBLE = argsOf(refOf("layout")).indexOf("Glazing");

describe("a sub-agent's streaming page write", () => {
  it("rides the child's step and the parent's one holder, keyed by the child", () => {
    const { draft, clock, child, step } = harness();
    const layout = child("agent-a");
    clock.at += 800;
    layout.stream("call-1", refOf("layout"), VISIBLE);

    const carried = step("agent-a", "call-1");
    expect(carried?.phase).toBe("running");
    expect(carried?.designDraft).toMatchObject({ ref: refOf("layout"), visible: true });
    expect(draft.html(refOf("layout"))).toContain("Studio Nord");
    expect(draft.source(refOf("layout"))).toContain("Beginners");
  });

  it("keeps parallel children apart, even when they use the same call id", () => {
    const { draft, clock, child, step } = harness();
    const layout = child("agent-a");
    const voice = child("agent-b");
    clock.at += 800;
    layout.stream("call-1", refOf("layout"), VISIBLE);
    voice.stream("call-1", refOf("voice"), VISIBLE);

    expect(step("agent-a", "call-1")?.designDraft?.ref).toBe(refOf("layout"));
    expect(step("agent-b", "call-1")?.designDraft?.ref).toBe(refOf("voice"));
    // One holder: the revisions are strictly increasing across both children.
    const revisions = [
      step("agent-a", "call-1")?.designDraft?.revision,
      step("agent-b", "call-1")?.designDraft?.revision
    ];
    expect(revisions[1]).toBeGreaterThan(revisions[0]!);
    expect(draft.html(refOf("voice"))).not.toBeNull();
  });

  it("is served as &draft=1 for the child's page", () => {
    const { draft, clock, child } = harness();
    clock.at += 800;
    child("agent-a").stream("call-1", refOf("layout"), VISIBLE);
    const served = { getState: () => ({ sessionId: SESSION }) };
    bindDesignDraft(served, draft);
    const deps = { store: served } as unknown as Parameters<typeof designDraftHtmlOf>[0];
    const response = serveDesignViewRequest(
      { projectRoots: [] },
      { sessionId: SESSION, relPath: refOf("layout") },
      { draft: true },
      () => [],
      (page) => designDraftHtmlOf(deps, SESSION, page)
    );
    expect(response.kind === "file" && response.body.toString("utf8")).toContain("Studio Nord");
  });

  it("stays while the child's step runs, across the parent's own rail updates", () => {
    const { draft, clock, child, settleRail } = harness();
    const layout = child("agent-a");
    clock.at += 800;
    layout.stream("call-1", refOf("layout"), VISIBLE);
    settleRail();
    settleRail();
    expect(draft.html(refOf("layout"))).not.toBeNull();
  });

  it("is dropped when the stream ends, and the executing step carries none", () => {
    const { draft, clock, child, step } = harness();
    const layout = child("agent-a");
    clock.at += 800;
    layout.stream("call-1", refOf("layout"), VISIBLE);
    layout.turn();
    expect(step("agent-a", "call-1")).toBeUndefined();
    expect(draft.html(refOf("layout"))).toBeNull();

    layout.progress({
      kind: "tool_started",
      toolCallId: "call-1",
      toolName: "workspace_create",
      argumentsJson: argsOf(refOf("layout"))
    });
    expect(step("agent-a", "call-1")?.phase).toBe("running");
    expect(step("agent-a", "call-1")?.designDraft).toBeUndefined();
  });

  it("is dropped when the child ends mid-stream", () => {
    const { draft, clock, child, step } = harness();
    const layout = child("agent-a");
    const other = child("agent-b");
    clock.at += 800;
    layout.stream("call-1", refOf("layout"), VISIBLE);
    other.stream("call-1", refOf("voice"), VISIBLE);
    layout.finish();
    expect(step("agent-a", "call-1")).toBeUndefined();
    expect(draft.html(refOf("layout"))).toBeNull();
    // The sibling's stream is untouched.
    expect(draft.html(refOf("voice"))).not.toBeNull();
  });

  it("maps a worktree child's page to the same ref in the parent's tree", () => {
    const { root, draft, clock, child, step } = harness();
    const worktree = makeTempDirSync("bridge-child-worktree-");
    const layout = child("agent-a");
    clock.at += 800;
    layout.progress({
      kind: "tool_streaming",
      toolCallId: "call-1",
      toolName: "workspace_create",
      argumentsJson: JSON.stringify({
        path: path.join(worktree, refOf("layout")),
        content: PAGE
      }).slice(0, 400),
      cwd: worktree
    });
    expect(root).not.toBe(worktree);
    expect(step("agent-a", "call-1")?.designDraft?.ref).toBe(refOf("layout"));
    expect(draft.html(refOf("layout"))).not.toBeNull();
  });

  it("makes no step and no draft outside a design chat or for a tool that writes no page", () => {
    const { bridge, child, store } = harness();
    bridge.designDraft = null;
    const layout = child("agent-a");
    layout.stream("call-1", refOf("layout"), VISIBLE);
    layout.progress({
      kind: "tool_streaming",
      toolCallId: "call-2",
      toolName: "workspace_read",
      argumentsJson: '{"path":"a.ts"}'
    });
    const run = store.getState().messages.find((m) => m.subAgentRun)?.subAgentRun;
    expect(run?.steps).toEqual([]);
  });
});
