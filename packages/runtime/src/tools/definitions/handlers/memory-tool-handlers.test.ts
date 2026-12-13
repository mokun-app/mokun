import { describe, expect, it, vi } from "vitest";

import type { MemoryService } from "../../../memory/memory-service.js";
import { handleMemoryTool } from "./memory-tool-handlers.js";

describe("handleMemoryTool — memory switched off in this space", () => {
  it("neither saves nor recalls, and tells the model where the switch is", async () => {
    const memoryService = new Proxy({} as MemoryService, {
      get: vi.fn(() => {
        throw new Error("memory service touched");
      })
    });
    for (const [name, args] of [
      ["extract_memory", { category: "fact", topic: "name", content: "The user is called Sam." }],
      ["recall_memories", { query: "name" }]
    ] as const) {
      const raw = await handleMemoryTool(name, args, {
        memoryService,
        memoryAvailable: () => false,
        workspaceHash: "w",
        sessionId: "s"
      });
      const result = JSON.parse(raw ?? "{}") as { success: boolean; error: string };
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/Settings › Memory & search/);
    }
  });
});

describe("handleMemoryTool — one-time opt-in offer", () => {
  const save = { category: "fact", topic: "name", content: "The user is called Sam." };

  function serviceSaving(): MemoryService {
    return {
      createWithSemanticDedup: vi.fn(async () => ({ record: { id: "m1", topic: "name" } }))
    } as unknown as MemoryService;
  }

  it("answers the off-result when the host offers nothing", async () => {
    const raw = await handleMemoryTool("extract_memory", save, {
      memoryService: serviceSaving(),
      memoryAvailable: () => false,
      workspaceHash: "w",
      sessionId: "s"
    });
    expect(JSON.parse(raw ?? "{}").error).toMatch(/Memory is off in general chats/);
  });

  it("continues into the same save once the user turned memory on", async () => {
    let on = false;
    const offerMemory = vi.fn(async () => {
      on = true;
      return "enabled" as const;
    });
    const memoryService = serviceSaving();
    const raw = await handleMemoryTool("extract_memory", save, {
      memoryService,
      memoryAvailable: () => on,
      offerMemory,
      workspaceHash: "w",
      sessionId: "s"
    });
    expect(offerMemory).toHaveBeenCalledTimes(1);
    expect(JSON.parse(raw ?? "{}").success).toBe(true);
    expect(memoryService.createWithSemanticDedup).toHaveBeenCalledTimes(1);
  });

  it("tells the model the user declined, and does not save", async () => {
    const memoryService = serviceSaving();
    const raw = await handleMemoryTool("extract_memory", save, {
      memoryService,
      memoryAvailable: () => false,
      offerMemory: async () => "declined",
      workspaceHash: "w",
      sessionId: "s"
    });
    expect(JSON.parse(raw ?? "{}").error).toMatch(/chose not to turn memory on/);
    expect(memoryService.createWithSemanticDedup).not.toHaveBeenCalled();
  });

  it("falls back to the off-result when the offer fails or enabling did not take", async () => {
    for (const offerMemory of [
      async () => {
        throw new Error("no client");
      },
      async () => "enabled" as const
    ]) {
      const raw = await handleMemoryTool("extract_memory", save, {
        memoryService: serviceSaving(),
        memoryAvailable: () => false,
        offerMemory,
        workspaceHash: "w",
        sessionId: "s"
      });
      expect(JSON.parse(raw ?? "{}").error).toMatch(/Settings › Memory & search/);
    }
  });

  it("never offers on recall", async () => {
    const offerMemory = vi.fn(async () => "enabled" as const);
    const raw = await handleMemoryTool(
      "recall_memories",
      { query: "name" },
      {
        memoryService: serviceSaving(),
        memoryAvailable: () => false,
        offerMemory,
        workspaceHash: "w"
      }
    );
    expect(offerMemory).not.toHaveBeenCalled();
    expect(JSON.parse(raw ?? "{}").success).toBe(false);
  });
});
