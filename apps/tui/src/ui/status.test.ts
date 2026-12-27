import { describe, expect, it } from "vitest";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { Footer, runState, type StatusSource } from "./status.js";

function source(activity: object | undefined, shared = false): StatusSource {
  const view = {
    focusedSessionId: "s1",
    sessionActivity: activity ? { s1: activity } : {},
    approvalMode: "accept-edits",
    models: { activeModel: null, activeProvider: null },
    // A phase that alone would read as waiting; only the status word counts.
    stream: { scalars: { generating: true, generationPhase: "awaiting_model" } }
  } as unknown as ChatStoreView;
  return {
    view: () => view,
    folder: () => "~/w",
    notice: () => null,
    shared: () => shared,
    runningSince: () => null,
    sidebarShown: () => true
  };
}

describe("run state", () => {
  it("follows the runtime's ranked status of the focused chat", () => {
    expect(runState(source({ status: "waiting_permission" }))).toContain("waiting for you");
    expect(runState(source({ status: "waiting_input" }))).toContain("waiting for you");
    expect(runState(source({ status: "running" }))).toContain("working");
    expect(runState(source({ status: "failed", error: "No model" }))).toContain("No model");
    expect(runState(source(undefined))).toBe("");
  });

  it("says in one line that the chat is shared with the app", () => {
    const shared = new Footer(source(undefined, true)).render(80);
    expect(shared[0]).toContain("This chat is shared with the Mokun app");
    expect(new Footer(source(undefined)).render(80).join("")).not.toContain("shared");
  });
});
