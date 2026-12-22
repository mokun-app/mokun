import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";
import { RecallMemoriesTool } from "./recall-memories-tool.js";
import type { MemoryCategory, MemoryRecord } from "./types.js";
import type { EmbeddingKind, EmbeddingProvider } from "../embeddings/embedding-provider.js";

const WS = "ws-related";

/**
 * Documents sit on fixed axes: the two cart notes are on the same theme
 * (cosine 0.8), the invoice note is unrelated to both. A query lands on its
 * own axis, so only the keyword half of a recall finds anything.
 */
function documentVector(text: string): number[] {
  if (text.includes("checkout")) return [1, 0, 0];
  if (text.includes("basket")) return [1, 0.75, 0];
  return [0, 1, 0];
}

class AxisEmbeddingProvider implements EmbeddingProvider {
  readonly id = "test-axes";
  readonly dimensions = 3;
  isReady(): boolean {
    return true;
  }
  async warmup(): Promise<void> {}
  async embed(texts: string[], kind: EmbeddingKind = "document"): Promise<number[][]> {
    return texts.map((text) => (kind === "query" ? [0, 0, 1] : documentVector(text)));
  }
}

async function seed(
  svc: MemoryService,
  topic: string,
  content: string,
  category: MemoryCategory = "fact"
): Promise<MemoryRecord> {
  const { record } = svc.create({
    workspaceHash: WS,
    sessionId: "s1",
    category,
    topic,
    content
  });
  await svc.embeddings.embedAndStore([record]);
  return record;
}

async function shopMemories(neighbourCategory: MemoryCategory = "fact") {
  const dbPath = join(makeTempDirSync("mokun-mem-related-"), "memories.db");
  const svc = new MemoryService({ dbPath, embeddingProvider: new AxisEmbeddingProvider() });
  const checkout = await seed(
    svc,
    "checkout flow",
    "The checkout page posts to the order service."
  );
  const basket = await seed(
    svc,
    "basket storage",
    "The basket lives in a signed cookie for thirty days.",
    neighbourCategory
  );
  const invoices = await seed(svc, "invoice numbering", "Invoices count up per calendar year.");
  return { svc, checkout, basket, invoices };
}

describe("related memories", () => {
  it("finds the stored memories on the same theme, nearest first, without the unrelated one", async () => {
    const { svc, checkout, basket } = await shopMemories();

    const related = await svc.embeddings.relatedTo([checkout.id], [WS], 5);

    expect(related.get(checkout.id)?.map((entry) => entry.memoryId)).toEqual([basket.id]);
  });

  it("appends the neighbour of a hit that the query itself did not match", async () => {
    const { svc, checkout, basket } = await shopMemories();
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });

    const result = await tool.executeHybrid({ query: "checkout" });

    expect(result.memories?.map((memory) => memory.id)).toEqual([checkout.id, basket.id]);
    expect(result.memories?.[0]?.relatedTo).toBeUndefined();
    expect(result.memories?.[1]?.relatedTo).toBe("checkout flow");
    expect(result.totalCount).toBe(2);
  });

  it("keeps a neighbour of another category out of a recall filtered by category", async () => {
    const { svc, checkout } = await shopMemories("decision");
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });

    const result = await tool.executeHybrid({ query: "checkout", category: "fact" });

    expect(result.memories?.map((memory) => memory.id)).toEqual([checkout.id]);
  });

  it("adds nothing while semantic search is switched off", async () => {
    const { svc, checkout } = await shopMemories();
    svc.embeddings.setEnabled(false);
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });

    const result = await tool.executeHybrid({ query: "checkout" });

    expect(result.memories?.map((memory) => memory.id)).toEqual([checkout.id]);
  });

  it("does not follow a neighbour the user deleted", async () => {
    const { svc, checkout, basket } = await shopMemories();
    svc.softDelete(basket.id, "Deleted by user");
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });

    const result = await tool.executeHybrid({ query: "checkout" });

    expect(result.memories?.map((memory) => memory.id)).toEqual([checkout.id]);
  });
});
