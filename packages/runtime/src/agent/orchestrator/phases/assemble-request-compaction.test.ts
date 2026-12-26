import { describe, expect, it, vi } from "vitest";

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { compactBeforeSend, type CompactBeforeSendHost } from "./assemble-request-compaction.js";
import { hostStub } from "../host-stub-test-support.js";

describe("compactBeforeSend", () => {
  it("leaves history whole when the run is stopped during the bridge call", async () => {
    const messages: ProviderMessage[] = Array.from({ length: 30 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `note ${index} about the garden plan`
    }));
    const stop = new AbortController();
    const retain = vi.fn();
    const host = hostStub<CompactBeforeSendHost>({
      recordRecovery: () => ({ allowed: true }),
      afterStructuralCompaction: vi.fn(),
      history: {
        maybeCompactHistory: async () => {
          stop.abort();
          return { compacted: false };
        },
        getHistory: () => messages,
        retainRecentMessagesForPayload: retain,
        shrinkMessagesForProviderPayload: retain,
        commitPayloadShrinkAsDurable: retain
      }
    });

    const result = await compactBeforeSend(host, {
      role: "main",
      turn: 1,
      contextBudget: 100,
      pressureTokens: 500,
      estimatedPromptTokens: 500,
      bridgeTurn: { abortSignal: stop.signal } as never,
      roomLeft: async () => false
    });

    expect(result.rewrote).toBe(false);
    expect(retain).not.toHaveBeenCalled();
  });
});
