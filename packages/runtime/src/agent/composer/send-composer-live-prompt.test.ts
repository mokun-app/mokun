import { describe, expect, it } from "vitest";

import { resolveModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import { applyLiveSystemPrompt, composeSystemPromptCacheKey } from "./send-composer-live-prompt.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { ToolSurfaceState } from "../orchestrator/host-tool-surface-state.js";
import { hostStub } from "../orchestrator/host-stub-test-support.js";

function hostWithLoadedSkill(): SendComposerHost {
  let systemPrompt = "You are Mokun.";
  const toolSurface = new ToolSurfaceState();
  const orchestrator = {
    get systemPrompt() {
      return systemPrompt;
    },
    toolSurface,
    updateSystemPrompt(prompt: string) {
      if (prompt === systemPrompt) return false;
      systemPrompt = prompt;
      toolSurface.bumpConstitutionGeneration();
      return true;
    }
  };
  let cache: { key: string; prompt: string } | null = null;
  return hostStub<SendComposerHost>({
    getCurrentOrchestrator: () => orchestrator,
    getSessionOrchestrator: () => null,
    getContextEpochController: () => ({
      getAmbientBaselineSections: () => "",
      getEpochId: () => null,
      isInitialized: () => false
    }),
    store: { getState: () => ({ activeModel: "qwen-e2e" }) },
    deps: {
      getWorkspaceSummary: () => "root: /tmp/project",
      workspaceRoot: "/tmp/project",
      getCavemanLevel: () => "off" as const,
      skillService: {
        renderActiveBodies: () => [
          {
            id: "impeccable",
            text: "[skill body: impeccable]\nFollow the brand register.\n[/skill body]"
          }
        ]
      }
    },
    setPromptCache: (next: { key: string; prompt: string } | null) => {
      cache = next;
    },
    getPromptCache: () => cache
  });
}

describe("composeSystemPromptCacheKey", () => {
  it("keys surface, caveman level and edit format", () => {
    const a = composeSystemPromptCacheKey({
      epochId: null,
      isChatSurface: false,
      cavemanLevel: "off",
      preferredEditFormat: "hashline"
    });
    const b = composeSystemPromptCacheKey({
      epochId: null,
      isChatSurface: true,
      cavemanLevel: "off",
      preferredEditFormat: "hashline"
    });
    expect(a).not.toBe(b);
    expect(a.startsWith("code\u0000off\u0000")).toBe(true);
  });

  it("keys the Context Epoch, so a replaced baseline rebuilds msg0", () => {
    const input = {
      isChatSurface: false,
      cavemanLevel: "off",
      preferredEditFormat: "hashline"
    };
    expect(composeSystemPromptCacheKey({ ...input, epochId: "ctx-epoch-a" })).not.toBe(
      composeSystemPromptCacheKey({ ...input, epochId: "ctx-epoch-b" })
    );
  });
});

describe("applyLiveSystemPrompt", () => {
  it("never writes a loaded skill body into the constitution", () => {
    const host = hostWithLoadedSkill();
    applyLiveSystemPrompt(host);
    const orch = host.getCurrentOrchestrator() as unknown as { systemPrompt: string };
    expect(orch.systemPrompt).not.toContain("impeccable");
    expect(orch.systemPrompt).not.toContain("skill body");
  });

  it("is a no-op when the constitution is already current", () => {
    const host = hostWithLoadedSkill();
    expect(applyLiveSystemPrompt(host)).toBe(true);
    expect(applyLiveSystemPrompt(host)).toBe(false);
    expect(
      (host.getCurrentOrchestrator() as unknown as { toolSurface: ToolSurfaceState }).toolSurface
        .constitutionGeneration
    ).toBe(1);
  });

  it("pins the prompt cache key so the next submit reuses msg0", () => {
    const host = hostWithLoadedSkill();
    applyLiveSystemPrompt(host);
    const preferredEditFormat = resolveModelRuntimeProfile("qwen-e2e").preferredEditFormat;
    expect(host.getPromptCache()?.key).toBe(
      composeSystemPromptCacheKey({
        epochId: null,
        isChatSurface: false,
        cavemanLevel: "off",
        preferredEditFormat
      })
    );
  });
});
