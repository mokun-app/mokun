import { describe, expect, it, vi } from "vitest";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleSessionAction } from "./session-processor.js";

function rename(renameSession: (id: string, title: string) => boolean, title: string) {
  const broadcastSessionListUpdated = vi.fn();
  const outcome = handleSessionAction(
    { deps: { renameSession } as unknown as IpcServerDeps, broadcastSessionListUpdated },
    "renameSession",
    { id: "s1", title }
  );
  return { outcome, broadcastSessionListUpdated };
}

describe("renameSession reasons", () => {
  it("names an empty title without touching the record", async () => {
    const renameSession = vi.fn(() => true);
    const { outcome } = rename(renameSession, "   ");
    expect(await outcome).toEqual({
      handled: true,
      result: { success: false, reason: "empty_title" }
    });
    expect(renameSession).not.toHaveBeenCalled();
  });

  it("names a chat with no saved record", async () => {
    const { outcome, broadcastSessionListUpdated } = rename(() => false, "New");
    expect(await outcome).toEqual({
      handled: true,
      result: { success: false, reason: "no_saved_chat" }
    });
    expect(broadcastSessionListUpdated).not.toHaveBeenCalled();
  });
});
