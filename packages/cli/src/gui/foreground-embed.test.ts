import { describe, expect, it, vi } from "vitest";

import { foregroundEmbedOf } from "./foreground-embed.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

function contextWith(embed: ReturnType<typeof vi.fn>): GuiRuntimeContext {
  return { memoryService: { embeddings: { embed } } } as unknown as GuiRuntimeContext;
}

describe("foregroundEmbedOf", () => {
  it("embeds on the interactive lane and keeps the caller's kind", async () => {
    const embed = vi.fn(async (texts: string[]) => texts.map(() => [1]));
    const ctx = contextWith(embed);

    await foregroundEmbedOf(ctx)(["prototype"], "document");
    await foregroundEmbedOf(ctx)(["question"], "query");
    await foregroundEmbedOf(ctx)(["untyped"]);

    expect(embed.mock.calls).toEqual([
      [["prototype"], "document", { lane: "interactive" }],
      [["question"], "query", { lane: "interactive" }],
      [["untyped"], "document", { lane: "interactive" }]
    ]);
  });

  it("is one function per runtime, so the prototype cache survives a new chat", () => {
    const ctx = contextWith(vi.fn());
    expect(foregroundEmbedOf(ctx)).toBe(foregroundEmbedOf(ctx));
    expect(foregroundEmbedOf(contextWith(vi.fn()))).not.toBe(foregroundEmbedOf(ctx));
  });

  it("reads the memory service when called, not when built", async () => {
    const ctx = { memoryService: undefined } as unknown as GuiRuntimeContext;
    const embed = foregroundEmbedOf(ctx);
    await expect(embed(["a"], "document")).resolves.toBeNull();

    const inner = vi.fn(async () => [[1]]);
    ctx.memoryService = {
      embeddings: { embed: inner }
    } as unknown as GuiRuntimeContext["memoryService"];
    await expect(embed(["a"], "document")).resolves.toEqual([[1]]);
  });
});
