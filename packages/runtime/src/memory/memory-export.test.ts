import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";
import { exportMemoriesMarkdown } from "./memory-export.js";
import type { EmbeddingKind, EmbeddingProvider } from "../embeddings/embedding-provider.js";

const WS = "ws-export";
const NOW = Date.UTC(2026, 11, 22);

/** The two cart notes sit on the same theme; the invoice note is on its own axis. */
class AxisEmbeddingProvider implements EmbeddingProvider {
  readonly id = "test-axes";
  readonly dimensions = 3;
  isReady(): boolean {
    return true;
  }
  async warmup(): Promise<void> {}
  async embed(texts: string[], _kind: EmbeddingKind = "document"): Promise<number[][]> {
    return texts.map((text) =>
      text.includes("checkout") ? [1, 0, 0] : text.includes("basket") ? [1, 0.75, 0] : [0, 1, 0]
    );
  }
}

async function shopMemories(): Promise<MemoryService> {
  const svc = new MemoryService({
    dbPath: join(makeTempDirSync("mokun-mem-export-"), "memories.db"),
    embeddingProvider: new AxisEmbeddingProvider()
  });
  const save = async (input: Parameters<MemoryService["create"]>[0]): Promise<void> => {
    await svc.embeddings.embedAndStore([svc.create(input).record]);
  };
  const base = { workspaceHash: WS, sessionId: "s1" };
  await save({
    ...base,
    category: "decision",
    topic: "checkout flow",
    content: "The checkout page posts to the order service.",
    validFrom: Date.UTC(2026, 2, 1)
  });
  await save({
    ...base,
    category: "fact",
    topic: "basket storage",
    content: "The basket lives in a Redis instance on the staging host."
  });
  await save({
    ...base,
    category: "fact",
    topic: "basket storage",
    content: "A signed cookie keeps the basket for thirty days; the cache server is gone.",
    tags: ["cart", "privacy"]
  });
  await save({
    ...base,
    category: "fact",
    topic: "invoice numbering",
    content: "Invoices count up\nper calendar year.",
    source: "user",
    fromOutsideContent: true
  });
  return svc;
}

describe("exportMemoriesMarkdown", () => {
  it("writes every live memory under its category with dates, source, tags and marks", async () => {
    const { markdown, count } = await exportMemoriesMarkdown(
      await shopMemories(),
      WS,
      "Shop relaunch",
      NOW
    );

    expect(count).toBe(3);
    expect(markdown.startsWith("# Shop relaunch\n\n3 memories, exported 2026-12-22.\n")).toBe(true);
    expect(markdown.indexOf("## decision")).toBeLessThan(markdown.indexOf("## fact"));
    expect(markdown).toContain(
      "### checkout flow\n\nThe checkout page posts to the order service."
    );
    expect(markdown).toContain("- since: 2026-03-01");
    expect(markdown).toContain("- tags: cart, privacy");
    expect(markdown).toContain("- source: user\n- outside content: yes");
    expect(markdown).toContain("Invoices count up\nper calendar year.");
  });

  it("lists what a memory replaced and links the memories on its theme", async () => {
    const { markdown } = await exportMemoriesMarkdown(await shopMemories(), WS, "Shop", NOW);
    const basket = markdown.slice(markdown.indexOf("### basket storage"));

    expect(basket).toMatch(
      /- replaced \d{4}-\d{2}-\d{2} \(recorded \d{4}-\d{2}-\d{2}\): The basket lives in a Redis instance on the staging host\./
    );
    expect(basket).toContain("- related: [[#checkout flow]]");
    expect(markdown).not.toContain("[[#invoice numbering]]");
  });

  it("is an empty document for a workspace without memories", async () => {
    const svc = await shopMemories();

    const { markdown, count } = await exportMemoriesMarkdown(svc, "ws-empty", "Empty", NOW);

    expect(count).toBe(0);
    expect(markdown).toBe("# Empty\n\n0 memories, exported 2026-12-22.\n");
  });
});
