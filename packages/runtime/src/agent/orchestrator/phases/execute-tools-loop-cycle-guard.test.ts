import { describe, expect, it, vi } from "vitest";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import {
  buildLoopWarningAdvisory,
  checkToolCallLoopCycle,
  type ToolCallLoopCycleHost
} from "./execute-tools-loop-cycle-guard.js";
import type { TurnContext } from "./types.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { hostStub } from "../host-stub-test-support.js";

vi.mock("../run-controls.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../run-controls.js")>()),
  setStructuredRunControl: vi.fn()
}));

describe("buildLoopWarningAdvisory", () => {
  it("is a structured optimization nudge, never free-form [SYSTEM WARNING:] prose", () => {
    for (const browserOnly of [true, false]) {
      const advisory = buildLoopWarningAdvisory(browserOnly);
      expect(advisory.kind).toBe("advisory");
      expect(advisory.family).toBe("optimization_nudge");
      expect(advisory.requiredNextAction).toBeTruthy();
      expect(advisory.exitCondition).toBeTruthy();
      expect(JSON.stringify(advisory)).not.toContain("[SYSTEM");
    }
  });

  it("keeps the browser-observation case distinct", () => {
    expect(buildLoopWarningAdvisory(true).summary).toMatch(/browser observation/);
    expect(buildLoopWarningAdvisory(false).summary).not.toMatch(/browser/);
  });
});

describe("web-collection switch from a browser observation loop", () => {
  function setup(fallbackNotified: boolean, collected: boolean) {
    const setRunControl = vi.fn();
    const noteWebCollectionFallback = vi.fn();
    const addMessage = vi.fn();
    const history = collected
      ? [{ role: "tool", content: JSON.stringify({ tool: "web_fetch", mode: "collect" }) }]
      : [];
    const host = hostStub<ToolCallLoopCycleHost>({
      history: { getHistory: () => history, addMessage },
      maybeRedirectWebCollectionDetour: () => null,
      loopGuard: {
        checkTurnCycle: () => ({ shouldAbort: true, shouldWarn: true }),
        reset: vi.fn()
      },
      registry: { has: (name: string) => name === "web_fetch" },
      submitCounters: {
        loopRecoveryCount: 4,
        webCollectionBrowserFallbackNotified: fallbackNotified,
        noteWebCollectionFallback
      },
      maxLoopRecoveries: 4,
      recordRecovery: (_input: unknown, limit: number) => ({ allowed: true, attempt: 1, limit }),
      setRunControl
    });
    const tctx = {
      role: "main",
      loopCtx: {
        taskHarness: { webIntent: "collection" },
        steering: { recentProductiveTurnStreak: 0, activeRecoveryProgress: 0 }
      }
    } as unknown as TurnContext;
    const calls = [
      { id: "c1", type: "function", function: { name: "browser_screenshot", arguments: "{}" } }
    ] as ProviderToolCall[];
    const run = () => checkToolCallLoopCycle(host, tctx, "", undefined, calls, () => {});
    return { run, setRunControl, noteWebCollectionFallback, addMessage };
  }

  it("speaks through a run control, never a raw history message", async () => {
    const f = setup(false, false);
    expect(await f.run()).not.toBeNull();
    expect(f.addMessage).not.toHaveBeenCalled();
    expect(f.setRunControl).toHaveBeenCalledWith(
      "web-collection-detour",
      expect.any(String),
      expect.objectContaining({ ttlTurns: 3 })
    );
  });

  it("books the fallback latch once and does not repeat a fallback already sent", async () => {
    const first = setup(false, true);
    await first.run();
    expect(first.noteWebCollectionFallback).toHaveBeenCalledTimes(1);
    expect(first.setRunControl).toHaveBeenCalledWith(
      "web-collection-fallback",
      expect.any(String),
      expect.objectContaining({ oneShot: true })
    );
    const again = setup(true, true);
    await again.run();
    expect(again.setRunControl).not.toHaveBeenCalled();
    expect(again.addMessage).not.toHaveBeenCalled();
  });
});

describe("tool-cycle diagnosis", () => {
  it("hands the router the tool names themselves, so a single writer is not read as a no-mutate stall", async () => {
    const invokeLoopRecovery = vi.fn(async () => "edit differently");
    const host = hostStub<ToolCallLoopCycleHost>({
      history: { getHistory: () => [] },
      maybeRedirectWebCollectionDetour: () => null,
      loopGuard: {
        checkTurnCycle: () => ({ shouldAbort: true, shouldWarn: true }),
        previousResultSummary: () => undefined,
        reset: vi.fn()
      },
      registry: { has: () => false },
      eventEmitter: { emit: vi.fn() },
      id: "orch",
      submitCounters: { loopRecoveryCount: 1, noteLoopRecovery: vi.fn() },
      maxLoopRecoveries: 4,
      recordRecovery: (_input: unknown, limit: number) => ({ allowed: true, attempt: 1, limit }),
      invokeLoopRecovery
    });
    const tctx = { role: "main", loopCtx: new LoopTurnContext() } as unknown as TurnContext;
    const calls = [
      { id: "c1", type: "function", function: { name: "workspace_replace", arguments: "{}" } }
    ] as ProviderToolCall[];
    await checkToolCallLoopCycle(host, tctx, "", undefined, calls, () => {});
    expect(invokeLoopRecovery).toHaveBeenCalledWith(
      "workspace_replace",
      expect.any(String),
      "main"
    );
  });
});
