import { describe, expect, it } from "vitest";

import { chatWorkspaceSummaryHead } from "./chat-workspace-summary.js";

const base = { projectName: "Atlas", sessionRoot: "/tmp/atlas/chats/s1", memoryEnabled: false };

describe("chatWorkspaceSummaryHead sentinels", () => {
  it("writes the manifest and memory sentinels independently", () => {
    const lines = (input: { memoryEnabled: boolean; hasProjectManifest?: boolean }) =>
      chatWorkspaceSummaryHead({ ...base, ...input });

    expect(lines({ memoryEnabled: false })).not.toContain("[MOKUN_CHAT_PROJECT_MANIFEST]");
    expect(lines({ memoryEnabled: true })).not.toContain("[MOKUN_CHAT_PROJECT_MANIFEST]");
    expect(lines({ memoryEnabled: false, hasProjectManifest: true })).toContain(
      "[MOKUN_CHAT_PROJECT_MANIFEST]"
    );
    expect(lines({ memoryEnabled: false, hasProjectManifest: true })).not.toContain(
      "[MOKUN_CHAT_PROJECT_HISTORY]"
    );
  });
});
