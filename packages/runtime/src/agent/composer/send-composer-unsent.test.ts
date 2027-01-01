import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AgentController } from "../controller/agent-controller.js";
import type { AgentControllerDeps } from "../controller/agent-controller-deps.js";
import { AgentStore } from "../store/agent-store.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { ImageAttachment } from "../../image/types.js";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function rig(deps: Partial<AgentControllerDeps> = {}) {
  const requests: ProviderMessage[][] = [];
  const root = makeTempDirSync("mokun-unsent-");
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request.messages);
        yield { choices: [{ index: 0, delta: { content: "Done." }, finish_reason: null }] };
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: root,
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => "",
    ...deps
  });
  const usersSeen = (): string[] =>
    requests
      .at(-1)!
      .filter((message) => message.role === "user")
      .map((message) => JSON.stringify(message.content));
  return { requests, root, store, controller, usersSeen };
}

/** A readiness gate that holds one submit until released. */
function holdableGate() {
  let held: Promise<void> | null = null;
  let release = (): void => {};
  return {
    gate: {
      name: "held",
      wait: () => {
        const waiting = held ?? Promise.resolve();
        held = null;
        return waiting;
      }
    },
    holdNext: () => {
      held = new Promise<void>((resolve) => (release = resolve));
    },
    release: () => release()
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 50));
const indexOf = (rows: string[], text: string) => rows.findIndex((row) => row.includes(text));

describe("a send stopped while it waits for the host", () => {
  it("still reaches the model's history, once", async () => {
    const readiness = holdableGate();
    const { controller, usersSeen } = rig({ submitReadiness: [readiness.gate] });
    await controller.sendComposer("Hello there");
    readiness.holdNext();
    const stopped = controller.sendComposer("Only the desserts");
    await tick();
    controller.cancel();
    readiness.release();
    await stopped;
    await controller.sendComposer("Go on");

    const users = usersSeen();
    expect(users.filter((row) => row.includes("Only the desserts"))).toHaveLength(1);
    expect(indexOf(users, "Only the desserts")).toBeLessThan(indexOf(users, "Go on"));
  });

  it("is written ahead of a later send that runs before it gives up", async () => {
    const readiness = holdableGate();
    const { controller, usersSeen } = rig({ submitReadiness: [readiness.gate] });
    await controller.sendComposer("Hello there");
    readiness.holdNext();
    const stopped = controller.sendComposer("Only the desserts");
    await tick();
    controller.cancel();
    await controller.sendComposer("Go on");
    readiness.release();
    await stopped;
    await controller.sendComposer("And then");

    const users = usersSeen();
    expect(users.filter((row) => row.includes("Only the desserts"))).toHaveLength(1);
    expect(indexOf(users, "Only the desserts")).toBeLessThan(indexOf(users, "Go on"));
  });

  it("keeps its picture with its message", async () => {
    const readiness = holdableGate();
    const { controller, root, usersSeen } = rig({ submitReadiness: [readiness.gate] });
    const file = path.join(root, "menu.png");
    writeFileSync(file, Buffer.from(PNG, "base64"));
    const image: ImageAttachment = {
      id: "img-1",
      sessionId: "chat",
      originalPath: file,
      tempPath: file,
      mimeType: "image/png",
      extension: ".png",
      sizeBytes: Buffer.from(PNG, "base64").length,
      width: 1,
      height: 1,
      createdAt: 1
    };
    await controller.sendComposer("Hello there");
    readiness.holdNext();
    const stopped = controller.sendComposer("Read this menu", { imageAttachments: [image] });
    await tick();
    controller.cancel();
    readiness.release();
    await stopped;
    await controller.sendComposer("Go on");

    const users = usersSeen();
    expect(users[indexOf(users, "Read this menu")]).toContain("data:image/png;base64,");
    expect(users[indexOf(users, "Go on")]).not.toContain("data:image/png");
  });
});

describe("a Stop hook that answers after its run was stopped", () => {
  it("shows no notice", async () => {
    let finish = (): void => {};
    let started = false;
    const passed = { blocked: false, notRun: [] as string[] };
    const hookRunner = {
      startSession: () => Promise.resolve(undefined),
      run: (event: string) => {
        if (event !== "Stop") return Promise.resolve(passed);
        started = true;
        return new Promise((resolve) => {
          finish = () => resolve({ ...passed, systemMessage: "formatted three files" });
        });
      },
      createMiddleware: () => (call: unknown, next: (value: unknown) => unknown) => next(call)
    };
    const { controller, store } = rig({ hookRunner: hookRunner as never });
    const stopped = controller.sendComposer("Summarise the menu");
    while (!started) await tick();
    controller.cancel();
    await stopped;
    finish();
    await tick();

    expect(JSON.stringify(store.getState().messages)).not.toContain("formatted three files");
  });
});
