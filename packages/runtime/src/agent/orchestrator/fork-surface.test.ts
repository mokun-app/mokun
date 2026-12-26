import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { WarmTurnSurface } from "../side-call/warm-side-call.js";
import { ToolSurfaceState } from "./host-tool-surface-state.js";
import { getForkSurface, recordLiveTurnSurface } from "./orchestrator-facade-helpers.js";

const surface = (livePrefix: ProviderMessage[]): WarmTurnSurface => ({
  modelId: "m",
  livePrefix,
  enableThinking: false
});

function hostWith(history: ProviderMessage[]) {
  return {
    toolSurface: new ToolSurfaceState(),
    history: { getHistory: () => history },
    getHistory: () => history
  };
}

describe("getForkSurface", () => {
  it("continues the live request with the answer written after it", () => {
    const history: ProviderMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "Plan a trip to Lisbon" }
    ];
    const host = hostWith(history);
    const live = [...history];
    recordLiveTurnSurface(host, surface(live));
    history.push({ role: "assistant", content: "Three days: Alfama, Belem, Sintra." });
    const fork = getForkSurface(host)!;
    expect(fork.livePrefix.slice(0, live.length)).toEqual(live);
    expect(fork.livePrefix.at(-1)).toEqual({
      role: "assistant",
      content: "Three days: Alfama, Belem, Sintra."
    });
  });

  it("returns the plain surface when nothing followed the request or history shrank", () => {
    const history: ProviderMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "hi" }
    ];
    const host = hostWith(history);
    recordLiveTurnSurface(host, surface([...history]));
    expect(getForkSurface(host)).toBe(host.toolSurface.lastLiveTurnSurface);
    history.length = 1;
    expect(getForkSurface(host)).toBe(host.toolSurface.lastLiveTurnSurface);
  });
});
