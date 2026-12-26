/**
 * `/compact` through the real owners: a live orchestrator that ran turns, and a
 * conversation whose history only exists in the store projection. The unit test
 * in `orchestrator/user-compaction.test.ts` mocks `maybeCompactHistory`, which
 * cannot see either defect.
 */

import { afterAll, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ProviderMessage
} from "../provider/openai-compatible-gateway.js";
import { AgentOrchestrator } from "./orchestrator/orchestrator.js";
import { resolveUserCompactionBridgeTurn } from "./orchestrator/user-compaction.js";
import { AgentStore } from "./store/agent-store.js";
import {
  createContextEpochController,
  createDefaultContextSourceRegistry
} from "./context-epoch/index.js";
import type { StoreMessage } from "../contracts/store-message.js";
import { handleSlashCommand } from "./composer/slash-handlers.js";
import {
  seedHistoryForNewOrchestrator,
  slashCommandHostOf
} from "./composer/send-composer-seed.js";
import type { SendComposerHost } from "./composer/send-composer-host.js";
import { ToolSurfaceState } from "./orchestrator/host-tool-surface-state.js";
import { UntrustedContentLedger } from "./provenance/untrusted-content-ledger.js";
import { hostStub } from "./orchestrator/host-stub-test-support.js";

const WORKSPACE_ROOT = makeTempDirSync("mokun-user-compact-");
afterAll(() => rmSync(WORKSPACE_ROOT, { recursive: true, force: true }));

const MODEL_BRIDGE =
  "## Goal\n- MODEL-WRITTEN BRIDGE: the answers are summarized here\n\n## Progress\n- answered six questions";

function chunk(content: string): ChatCompletionChunk {
  return { choices: [{ index: 0, delta: { content }, finish_reason: null }] };
}
const STOP: ChatCompletionChunk = { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };

/** Answers every turn with a distinct prose answer and the bridge turn with MODEL_BRIDGE. */
function makeGateway() {
  const requests: ChatCompletionRequest[] = [];
  return {
    requests,
    bridgeRequests: () =>
      requests.filter((request) =>
        String(request.messages.at(-1)?.content).includes("[CONTEXT BRIDGE TURN]")
      ),
    async *streamChatCompletion(request: ChatCompletionRequest) {
      requests.push(request);
      const isBridge = String(request.messages.at(-1)?.content).includes("[CONTEXT BRIDGE TURN]");
      yield chunk(
        isBridge
          ? MODEL_BRIDGE
          : `Answer ${requests.length}: this is a complete direct answer with enough concrete detail to finish the chat turn cleanly.`
      );
      yield STOP;
    }
  };
}

const modelForRole = async (role: string) => ({
  role,
  modelId: "main-model",
  source: "default" as const
});

describe("/compact on a live orchestrator", () => {
  it("writes the bridge with the model as an append-turn on the live surface", async () => {
    const gateway = makeGateway();
    const orchestrator = new AgentOrchestrator({
      gateway: gateway as never,
      systemPrompt: "LIVE SYSTEM PROMPT",
      workspaceRoot: WORKSPACE_ROOT,
      tools: [],
      responseMode: "chat",
      maxTurns: 2,
      finalQaGateMode: "off",
      modelForRole: modelForRole as never
    });
    for (let i = 0; i < 6; i += 1) await orchestrator.execute(`question ${i}`, undefined, "main");
    expect(gateway.bridgeRequests()).toHaveLength(0);

    const outcome = await orchestrator.compactHistoryForUser();

    expect(outcome.compacted).toBe(true);
    expect(outcome.bridgeSource).toBe("append-turn");
    const [bridge] = gateway.bridgeRequests();
    expect(bridge?.messages[0]).toEqual({ role: "system", content: "LIVE SYSTEM PROMPT" });
    expect(String(orchestrator.getHistory()[0]?.content)).toContain("MODEL-WRITTEN BRIDGE");
  });

  it("hands the bridge call the session abort signal, so cancel() stops it", async () => {
    const gateway = makeGateway();
    const orchestrator = new AgentOrchestrator({
      gateway: gateway as never,
      systemPrompt: "LIVE SYSTEM PROMPT",
      workspaceRoot: WORKSPACE_ROOT,
      tools: [],
      responseMode: "chat",
      maxTurns: 2,
      finalQaGateMode: "off",
      modelForRole: modelForRole as never
    });
    for (let i = 0; i < 6; i += 1) await orchestrator.execute(`question ${i}`, undefined, "main");
    const before = orchestrator.getHistory().length;

    let signal: AbortSignal | undefined;
    const stream = gateway.streamChatCompletion.bind(gateway);
    gateway.streamChatCompletion = async function* (
      request: ChatCompletionRequest,
      _tools?: unknown,
      abortSignal?: AbortSignal
    ) {
      if (String(request.messages.at(-1)?.content).includes("[CONTEXT BRIDGE TURN]")) {
        signal = abortSignal;
        orchestrator.cancel();
      }
      yield* stream(request);
    };

    const outcome = await orchestrator.compactHistoryForUser();

    expect(signal, "the bridge call carries a signal").toBeDefined();
    expect(signal?.aborted).toBe(true);
    expect(outcome.compacted, "a cancelled bridge commits nothing").toBe(false);
    expect(orchestrator.getHistory()).toHaveLength(before);
    expect(orchestrator.run.abortController, "the slot is released").toBeNull();
  });

  it("falls back to the deterministic seed before any live turn ran", async () => {
    const gateway = makeGateway();
    const orchestrator = new AgentOrchestrator({
      gateway: gateway as never,
      systemPrompt: "system",
      workspaceRoot: WORKSPACE_ROOT,
      tools: [],
      responseMode: "chat",
      initialMessages: Array.from({ length: 24 }, (_, i) => ({
        role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: `turn ${i} ${"x".repeat(200)}`
      })),
      modelForRole: modelForRole as never
    });

    const outcome = await orchestrator.compactHistoryForUser();

    expect(outcome.compacted).toBe(true);
    expect(outcome.bridgeSource).toBe("deterministic");
    expect(gateway.requests).toHaveLength(0);
  });

  it("does not reuse a surface that is warm for another model", async () => {
    const toolSurface = new ToolSurfaceState();
    toolSurface.noteLiveTurnSurface({
      modelId: "old-model",
      livePrefix: [],
      enableThinking: false
    });
    const host = {
      systemPrompt: "system",
      toolSurface,
      activeRunControls: new Map(),
      owner: { getServedContextTokens: undefined },
      modelProfileCache: new Map(),
      modelForRole: modelForRole as never
    };
    expect(await resolveUserCompactionBridgeTurn(host, "main")).toBeUndefined();
  });
});

describe("/compact after a cold start", () => {
  const stored = (n: number): StoreMessage[] =>
    Array.from({ length: n }, (_, i) => ({
      id: String(i),
      order: i,
      role: i % 2 === 0 ? "user" : "assistant",
      text: `message ${i} ${"x".repeat(200)}`,
      createdAt: i
    }));

  function makeHost(messages: StoreMessage[], generating = false) {
    const store = new AgentStore({ sessionId: "cold-session", messages, generating });
    let sessionOrchestrator: AgentOrchestrator | null = null;
    const host = hostStub<SendComposerHost>({
      store,
      deps: {
        gateway: makeGateway(),
        workspaceRoot: WORKSPACE_ROOT,
        maxContextMessages: 100,
        selectionStore: { getModelForRole: modelForRole }
      },
      getPromptCache: () => null,
      getSessionOrchestrator: () => sessionOrchestrator,
      setSessionOrchestrator: (orchestrator: AgentOrchestrator | null) => {
        sessionOrchestrator = orchestrator;
      },
      getContextEpochController: () =>
        createContextEpochController(createDefaultContextSourceRegistry()),
      getSessionLedger: () => ({ ledger: new UntrustedContentLedger(), isNew: true }),
      pruneAutoSurfaceAtCompaction: vi.fn()
    });
    const compact = () =>
      handleSlashCommand({ type: "compact" }, host.deps, store, slashCommandHostOf(host));
    const lastNotice = () => store.getState().messages.at(-1)?.text ?? "";
    return { host, compact, lastNotice };
  }

  it("compacts the stored messages instead of reporting no history", async () => {
    const { host, compact, lastNotice } = makeHost(stored(30));

    await compact();

    expect(lastNotice()).toContain("Context compacted");
    // The next send seeds from this orchestrator, so it continues on the bridge.
    const seeded: ProviderMessage[] = seedHistoryForNewOrchestrator(host, false);
    expect(String(seeded[0]?.content)).toContain("CONTEXT BRIDGE");
    expect(seeded.length).toBeLessThan(30);
  });

  it("still says there is no history when the conversation has none", async () => {
    const { compact, lastNotice } = makeHost([]);
    await compact();
    expect(lastNotice()).toContain("No live session history");
  });

  it("reports busy, not empty, while a turn is generating without an orchestrator", async () => {
    const { compact, lastNotice } = makeHost(stored(30), true);
    await compact();
    expect(lastNotice()).toContain("Cannot compact while a turn is running");
  });
});
