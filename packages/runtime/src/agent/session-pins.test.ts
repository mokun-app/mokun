import { describe, expect, it } from "vitest";
import { EMPTY_SESSION_PINS, normalizeSessionPins } from "./session-pins.js";

describe("session composer pins", () => {
  it("normalizes MCP ids and ignores legacy tool-group and skill pins", () => {
    const pins = normalizeSessionPins({
      chatToolGroups: ["web", "code"],
      chatMcpServers: [" github ", "", "github", 12],
      chatSkills: ["slide-deck"]
    } as never);
    expect(pins).toEqual({ chatMcpServers: ["github"] });
  });

  it("treats missing pins as empty, not a settings fallback", () => {
    expect(normalizeSessionPins({})).toEqual(EMPTY_SESSION_PINS);
  });
});
