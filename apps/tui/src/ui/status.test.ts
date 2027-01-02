import { describe, expect, it } from "vitest";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { Footer, Header, runState, type StatusSource } from "./status.js";

function source(activity: object | undefined, shared = false): StatusSource {
  const view = {
    focusedSessionId: "s1",
    sessionActivity: activity ? { s1: activity } : {},
    approvalMode: "accept-edits",
    models: { activeModel: null, activeProvider: null },
    connection: "ready",
    // A phase that alone would read as waiting; only the status word counts.
    stream: { scalars: { generating: true, generationPhase: "awaiting_model" } }
  } as unknown as ChatStoreView;
  return {
    view: () => view,
    folder: () => "~/w",
    title: () => "Tide table",
    notice: () => null,
    shared: () => shared,
    runningSince: () => null,
    sidebarShown: () => true,
    asking: () => false
  };
}

describe("run state", () => {
  it("follows the runtime's ranked status of the focused chat", () => {
    expect(runState(source({ status: "waiting_permission" }))).toContain("waiting for you");
    expect(runState(source({ status: "waiting_input" }))).toContain("waiting for you");
    expect(runState(source({ status: "running" }))).toContain("stop");
    expect(runState(source({ status: "failed", error: "No model" }))).toContain("No model");
    expect(runState(source(undefined))).toBe("");
  });

  it("names the list that stops a command alone while the answer waits for one", () => {
    const at = (phase: string) => {
      const running = source({ status: "running" });
      const steps = [{ id: "s", phase, shellTaskId: "sh-1" }];
      Object.assign(running.view().stream, { liveTurn: { turnId: "t", startedAt: 0, steps } });
      return runState(running);
    };
    expect(at("running")).toContain("/tasks");
    expect(at("completed")).not.toContain("/tasks");
  });

  it("says in the header that the chat is shared with the app", () => {
    expect(new Header(source(undefined, true)).render(80)[0]).toContain(
      "shared with the Mokun app"
    );
    expect(new Header(source(undefined)).render(80).join("")).not.toContain("shared");
  });

  it("keeps the key that stops a run on a narrow terminal", () => {
    const running = new Footer(source({ status: "running" })).render(44).join("\n");
    expect(running).toContain("esc stop");
  });

  it("says below the chat that there is newer text, not over it", () => {
    const up = { ...source(undefined), scrolledUp: () => true };
    expect(new Footer(up).render(100).join("\n")).toContain("↓ ctrl+end");
    expect(new Footer(source(undefined)).render(100).join("\n")).not.toContain("ctrl+end");
  });
});
