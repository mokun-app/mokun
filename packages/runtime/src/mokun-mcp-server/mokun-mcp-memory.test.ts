import { existsSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { MemoryService } from "../memory/memory-service.js";
import { searchMemoriesReadOnly } from "./mokun-mcp-memory.js";

describe("searchMemoriesReadOnly", () => {
  it("searches only the given workspaces, and never creates a database", () => {
    const dir = makeTempDirSync("mokun-mcp-memory-");
    const dbPath = path.join(dir, "memories.db");
    expect(
      searchMemoriesReadOnly({ dbPath, workspaceHashes: ["ws"], query: "deploy", maxResults: 5 })
    ).toEqual([]);
    expect(existsSync(dbPath)).toBe(false);

    const service = new MemoryService({ dbPath });
    service.create({
      workspaceHash: "anything",
      sessionId: "s",
      category: "preference",
      topic: "deploy-language",
      content: "Answer deploy questions in German."
    } as Parameters<MemoryService["create"]>[0]);
    service.create({
      workspaceHash: "ws",
      sessionId: "s",
      category: "decision",
      topic: "deploy-target",
      content: "We deploy with fly.io."
    } as Parameters<MemoryService["create"]>[0]);
    service.create({
      workspaceHash: "other",
      sessionId: "s",
      category: "decision",
      topic: "deploy-elsewhere",
      content: "Another project deploys to AWS."
    } as Parameters<MemoryService["create"]>[0]);
    service.close();

    const hits = searchMemoriesReadOnly({
      dbPath,
      workspaceHashes: ["ws"],
      query: "deploy",
      maxResults: 5
    });
    expect(hits.map((hit) => hit.topic)).toEqual(["deploy-target"]);
  });
});
