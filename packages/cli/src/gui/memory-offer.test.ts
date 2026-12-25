import { defaultSettings, type AppSettings } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { memoryOfferFor } from "./memory-offer.js";
import type { SessionScope } from "./session-scope.js";

const mocks = vi.hoisted(() => ({
  generic: true,
  runs: new Set<string>(),
  hub: true
}));

vi.mock("./project-context.js", () => ({
  projectOf: () => ({ genericChatSpace: mocks.generic })
}));
vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  existingAgentRunHub: () =>
    mocks.hub
      ? { ledger: { get: (id: string) => (mocks.runs.has(id) ? { sessionId: id } : undefined) } }
      : undefined
}));
vi.mock("./settings-apply.js", () => ({
  createSettingsUpdater: (ctx: GuiRuntimeContext) => ({
    changeSettings: async (change: (current: AppSettings) => AppSettings) => {
      ctx.settings = change(ctx.settings);
    }
  })
}));

function boot(overrides: Partial<AppSettings> = {}, scopeOverrides: Partial<SessionScope> = {}) {
  const ctx = {
    isChatMode: true,
    ipcServer: { broadcastState: vi.fn() },
    settings: { ...defaultSettings, ...overrides }
  } as unknown as GuiRuntimeContext;
  const scope = { sessionId: "chat-1", incognito: false, ...scopeOverrides } as SessionScope;
  return { ctx, scope };
}

const answer = (optionId: string) => async () => ({ answers: [{ optionId }] });

beforeEach(() => {
  mocks.generic = true;
  mocks.hub = true;
  mocks.runs.clear();
});

describe("memoryOfferFor", () => {
  it("turns memory on through the settings owner and records the answer", async () => {
    const { ctx, scope } = boot();
    const verdict = await memoryOfferFor(ctx, scope, answer("on"))();
    expect(verdict).toBe("enabled");
    expect(ctx.settings.chatSpaceMemoryEnabled).toBe(true);
    expect(ctx.settings.chatSpaceMemoryOffered).toBe(true);
    expect(ctx.ipcServer.broadcastState).toHaveBeenCalledTimes(1);
  });

  it("records a refusal without turning memory on", async () => {
    const { ctx, scope } = boot();
    expect(await memoryOfferFor(ctx, scope, answer("off"))()).toBe("declined");
    expect(ctx.settings.chatSpaceMemoryEnabled).not.toBe(true);
    expect(ctx.settings.chatSpaceMemoryOffered).toBe(true);
  });

  it("does not spend the offer on a dismissed question and asks no second time this run", async () => {
    const { ctx, scope } = boot();
    const park = vi.fn(async () => null);
    const offer = memoryOfferFor(ctx, scope, park);
    expect(await offer()).toBe("declined");
    expect(ctx.settings.chatSpaceMemoryOffered).not.toBe(true);
    expect(await offer()).toBe("unasked");
    expect(park).toHaveBeenCalledTimes(1);
  });

  it("asks once for parallel saves", async () => {
    const { ctx, scope } = boot();
    const park = vi.fn(answer("on"));
    const offer = memoryOfferFor(ctx, scope, park);
    const verdicts = await Promise.all([offer(), offer()]);
    expect(verdicts).toEqual(["enabled", "enabled"]);
    expect(park).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a project chat", () => (mocks.generic = false), {}, {}],
    ["an incognito chat", () => undefined, {}, { incognito: true }],
    ["an agent run", () => mocks.runs.add("chat-1"), {}, {}],
    ["an answered offer", () => undefined, { chatSpaceMemoryOffered: true }, {}]
  ])("never asks in %s", async (_label, arrange, settings, scopeFacts) => {
    arrange();
    const { ctx, scope } = boot(settings, scopeFacts);
    const park = vi.fn(answer("on"));
    expect(await memoryOfferFor(ctx, scope, park)()).toBe("unasked");
    expect(park).not.toHaveBeenCalled();
    expect(ctx.settings.chatSpaceMemoryEnabled).not.toBe(true);
  });

  it("asks when no agent has ever run in this runtime", async () => {
    mocks.hub = false;
    const { ctx, scope } = boot();
    expect(await memoryOfferFor(ctx, scope, answer("off"))()).toBe("declined");
  });

  it("fails open when the question cannot be put", async () => {
    const { ctx, scope } = boot();
    const park = async () => {
      throw new Error("no client");
    };
    expect(await memoryOfferFor(ctx, scope, park)()).toBe("unasked");
  });
});
