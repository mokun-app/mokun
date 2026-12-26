import { describe, expect, it, vi } from "vitest";
import { TALK_MODE_NOTICE } from "../../../speech/talk/talk-mode-notice.js";
import { refreshTurnRunControls } from "./assemble-request.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { RunControlEntry } from "./run-control-types.js";

function host(talk: boolean) {
  const activeRunControls = new Map<string, RunControlEntry>();
  const setRunControl = vi.fn((key: string, content: string) => {
    activeRunControls.set(key, { content } as unknown as RunControlEntry);
  });
  return {
    activeRunControls,
    setRunControl,
    registry: { all: () => [] },
    owner: { getTalkMode: () => talk }
  } as unknown as Parameters<typeof refreshTurnRunControls>[0];
}

const chatTurn = { responseMode: "chat" } as unknown as LoopTurnContext;

describe("talk mode run control", () => {
  it("serves the talk note as an informational run control while talk mode is on", () => {
    const turn = host(true);
    refreshTurnRunControls(turn, chatTurn);
    expect(turn.setRunControl).toHaveBeenCalledWith("talk-mode", TALK_MODE_NOTICE, {
      family: "informational_note"
    });
  });

  it("retires the note when talk mode ends and names no tool", () => {
    const turn = host(true);
    refreshTurnRunControls(turn, chatTurn);
    expect(turn.activeRunControls.has("talk-mode")).toBe(true);
    const off = host(false);
    off.activeRunControls.set("talk-mode", {
      content: TALK_MODE_NOTICE
    } as unknown as RunControlEntry);
    refreshTurnRunControls(off, chatTurn);
    expect(off.activeRunControls.has("talk-mode")).toBe(false);
    expect(TALK_MODE_NOTICE).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
  });
});
