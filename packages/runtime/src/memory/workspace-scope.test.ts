import { describe, expect, it } from "vitest";

import type { MemoryRecord } from "./types.js";
import { rankMemoryRecords } from "./workspace-scope.js";

function memory(id: string, content: string): MemoryRecord {
  return {
    id,
    workspaceHash: "workspace",
    sessionId: "session",
    category: "fact",
    topic: id,
    content,
    confidence: 0.9,
    source: "user",
    lastValidatedAt: Date.now(),
    createdAt: Date.now(),
    supersedes: undefined,
    sessionIdRef: "session",
    tags: [],
    state: "live",
    deletedAt: undefined
  };
}

describe("rankMemoryRecords", () => {
  it("ranks unspaced-script memories by the words of the query", () => {
    const ranked = rankMemoryRecords(
      [
        memory("other", "用户使用浅色主题的旧设置"),
        memory("dark", "用户喜欢使用深色模式"),
        memory("auth", "ユーザーは認証フローにOAuthを使う")
      ],
      "深色模式"
    );
    expect(ranked[0]?.id).toBe("dark");
  });

  it("lets a word found in every memory carry no weight, in any language", () => {
    const ranked = rankMemoryRecords(
      [
        memory("a", "le projet utilise pnpm"),
        memory("b", "le projet utilise vite et le routeur"),
        memory("c", "le projet utilise tailwind")
      ],
      "le routeur"
    );
    expect(ranked[0]?.id).toBe("b");
  });
});
