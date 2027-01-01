import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { AgentController } from "./agent-controller.js";
import { AgentStore } from "../store/agent-store.js";

type Delta = NonNullable<ChatCompletionChunk["choices"][number]["delta"]>;
type Row = { role: string; content?: unknown };

const chunk = (delta: Delta, finish_reason: "stop" | null = null): ChatCompletionChunk => ({
  choices: [{ index: 0, delta, finish_reason }]
});

/** The first stream sends `deltas`, then `burst` at once, then hangs until the Stop; later ones answer "Done." */
function stoppableController(deltas: Delta[], endsWith: "throw" | "return", burst: Delta[] = []) {
  const requests: Row[][] = [];
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion(request: { messages: Row[] }, _t: unknown, signal: AbortSignal) {
        requests.push(request.messages.map((message) => ({ ...message })));
        if (requests.length > 1) {
          yield chunk({ content: "Done." });
          yield chunk({}, "stop");
          return;
        }
        for (const delta of deltas) {
          yield chunk(delta);
          // Past the live throttle, so the next delta shows as well.
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        for (const delta of burst) yield chunk(delta);
        await until(() => signal.aborted);
        if (endsWith === "throw") throw new DOMException("aborted", "AbortError");
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: makeTempDirSync("mokun-controller-stop-"),
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => ""
  });
  return { store, controller, requests };
}

async function until(predicate: () => boolean): Promise<void> {
  while (!predicate()) await new Promise((resolve) => setTimeout(resolve, 5));
}

const rows = (store: AgentStore) =>
  store.getState().messages.map((message) => `${message.role}: ${message.text}`);

describe("AgentController Stop while the model writes", () => {
  it.each(["throw", "return"] as const)(
    "keeps the answer so far in the chat and in the next request (stream ends by %s)",
    async (endsWith) => {
      const { store, controller, requests } = stoppableController(
        [{ content: "1. Harbour lights blink." }, { content: "\n2. Fog horns" }],
        endsWith
      );
      const run = controller.sendComposer("List facts");
      await until(() => (store.getState().streamingText ?? "").includes("Fog horns"));
      controller.cancel();
      const partial = "1. Harbour lights blink.\n2. Fog horns";
      const stopped = "system: Stopped by you. What was done so far stays.";
      expect(rows(store)).toEqual(["user: List facts", `assistant: ${partial}`, stopped]);
      expect(store.getState().generationPhase).toBe("stopped");
      await run;

      await controller.sendComposer("Go on");
      expect(rows(store)).toEqual([
        "user: List facts",
        `assistant: ${partial}`,
        stopped,
        "user: Go on",
        "assistant: Done."
      ]);
      const sent = requests[1]!.filter((message) => message.role !== "system");
      const answers = sent.filter((message) => message.role === "assistant");
      expect(answers.map((message) => message.content)).toEqual([partial]);
      expect(sent.indexOf(answers[0]!)).toBeLessThan(
        sent.findIndex((message) => String(message.content).includes("Go on"))
      );
    }
  );

  it("shows the words the live throttle still held back, as the model has them", async () => {
    const { store, controller, requests } = stoppableController(
      [{ content: "North ferry, " }],
      "return",
      [{ content: "east " }, { content: "ferry" }]
    );
    store.setState((prev) => ({ ...prev, approvalMode: "plan" }));
    const run = controller.sendComposer("List the ferries");
    await until(() => (store.getState().streamingText ?? "").includes("east"));
    controller.cancel();
    await run;
    expect(rows(store)).toEqual([
      "user: List the ferries",
      "assistant: North ferry, east ferry",
      "system: Stopped by you. What was done so far stays."
    ]);
    expect(store.getState()).toMatchObject({ generating: false, generationPhase: "stopped" });
    expect(store.getState().generationNotice).toBeTruthy();
    expect(store.getState().streamingText ?? "").toBe("");
    // Half a plan is not offered for approval.
    expect(JSON.stringify(store.getState().messages)).not.toContain("planApproval");
    await controller.sendComposer("Go on");
    const answers = requests[1]!.filter((message) => message.role === "assistant");
    expect(answers.map((message) => message.content)).toEqual(["North ferry, east ferry"]);
  });

  it("leaves the steps on the stopped turn, not on the answer before it", async () => {
    const { store, controller } = stoppableController(
      [{ reasoning_content: "Weighing two ferry routes." }],
      "return"
    );
    store.applyAssistantMessage("An earlier answer.");
    const run = controller.sendComposer("Which ferry?");
    await until(() => (store.getState().streamingReasoning ?? "").includes("ferry routes"));
    controller.cancel();
    await run;
    const [earlier, , stopped] = store.getState().messages;
    expect(earlier?.turnPresentation).toBeUndefined();
    expect(stopped).toMatchObject({ role: "assistant", text: "" });
    expect(stopped?.reasoning).toBe("Weighing two ferry routes.");
  });
});
