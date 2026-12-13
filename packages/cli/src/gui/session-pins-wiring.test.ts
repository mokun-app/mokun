import { describe, expect, it } from "vitest";
import { EMPTY_SESSION_PINS, type SessionComposerPins } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { restoreSessionPinsFromRecord } from "./session-pins-wiring.js";
import { UnsavedSessionStash } from "./unsaved-session-stash.js";

function fakeCtx(): GuiRuntimeContext {
  return { unsavedSessions: new UnsavedSessionStash() } as unknown as GuiRuntimeContext;
}

function scopeOf(sessionId: string) {
  return { sessionId, pins: { ...EMPTY_SESSION_PINS } as SessionComposerPins };
}

describe("session composer pin wiring", () => {
  it("a new empty chat starts without another chat's pins", () => {
    const ctx = fakeCtx();
    ctx.unsavedSessions.keep({
      sessionId: "a",
      workspaceOverride: null,
      workingFolder: null,
      pins: { chatMcpServers: ["github"] }
    });
    const b = scopeOf("b");
    restoreSessionPinsFromRecord(ctx, b, null);
    expect(b.pins).toEqual(EMPTY_SESSION_PINS);
  });

  it("restores persisted pins for a saved session (the record wins over any stash)", () => {
    const ctx = fakeCtx();
    ctx.unsavedSessions.keep({
      sessionId: "a",
      workspaceOverride: null,
      workingFolder: null,
      pins: { chatMcpServers: ["stale"] }
    });
    const a = scopeOf("a");
    restoreSessionPinsFromRecord(ctx, a, { chatMcpServers: ["github", "notion"] });
    expect(a.pins.chatMcpServers).toEqual(["github", "notion"]);
  });

  it("an unsaved chat gets back the pins it had when its scope went away", () => {
    const ctx = fakeCtx();
    ctx.unsavedSessions.keep({
      sessionId: "empty",
      workspaceOverride: null,
      workingFolder: null,
      pins: { chatMcpServers: ["github"] }
    });
    const empty = scopeOf("empty");
    restoreSessionPinsFromRecord(ctx, empty, null);
    expect(empty.pins.chatMcpServers).toEqual(["github"]);
  });
});
