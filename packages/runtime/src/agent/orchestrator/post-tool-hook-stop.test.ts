/**
 * HK1 — a project hook that ends the run is a harness stop and must reach the
 * USER, not only the model's history.
 */
import { describe, expect, it } from "vitest";

import { runPostToolBatchHook } from "./tool-call/tool-call-post-effects-hooks.js";
import type { PostEffectContext } from "./tool-call/tool-call-post-effects-context.js";

function ctx(hookResult: Record<string, unknown>): PostEffectContext {
  const messages: Array<{ role: string; content: string }> = [];
  return {
    hookRunner: { run: async () => hookResult },
    regularCalls: [
      { id: "c1", type: "function", function: { name: "workspace_create", arguments: "{}" } }
    ],
    compactedResults: [
      {
        id: "c1",
        name: "workspace_create",
        content: "{}",
        modelContent: "{}",
        compactedContent: "{}"
      }
    ],
    workspaceRoot: "/tmp",
    history: { addMessage: (m: { role: string; content: string }) => messages.push(m) },
    // Exposed for the assertions below.
    __messages: messages
  } as unknown as PostEffectContext;
}

describe("PostToolBatch hook stop carries its reason (HK1)", () => {
  it("returns the reason alongside the verdict", async () => {
    const c = ctx({ blocked: true, reason: "lint gate failed on staged files" });
    const verdict = await runPostToolBatchHook(c);
    expect(verdict.blocked).toBe(true);
    expect(verdict.reason).toBe("lint gate failed on staged files");
  });

  it("substitutes a reason when the hook gives none, rather than stopping silently", async () => {
    const verdict = await runPostToolBatchHook(ctx({ blocked: true }));
    expect(verdict.blocked).toBe(true);
    expect(verdict.reason).toBeTruthy();
  });

  it("still records the block for the model", async () => {
    const c = ctx({ blocked: true, reason: "why" });
    await runPostToolBatchHook(c);
    const messages = (c as unknown as { __messages: Array<{ content: string }> }).__messages;
    expect(messages[0]!.content).toContain("PROJECT HOOK BLOCKED CONTINUATION");
    expect(messages[0]!.content).toContain("why");
  });

  it("does not block when the hook is happy", async () => {
    expect((await runPostToolBatchHook(ctx({ blocked: false }))).blocked).toBe(false);
  });

  it("is a no-op without a hook runner", async () => {
    const c = { hookRunner: undefined, regularCalls: [] } as unknown as PostEffectContext;
    expect((await runPostToolBatchHook(c)).blocked).toBe(false);
  });
});
