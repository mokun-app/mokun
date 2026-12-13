import { describe, expect, it } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import {
  moveRefusalText,
  moveSessionParams,
  moveTargets,
  movedText,
  readSessionMoveOutcome
} from "./session-move.js";
import type { ChatProjectSummary } from "./session-store.js";

const ok = (result: unknown): ExecuteOutcome => ({ kind: "ok", id: "1", result });
const garden: ChatProjectSummary = { id: "garden", name: "Garden" };
const shared: ChatProjectSummary = {
  id: "default-chat",
  name: "Mokun Chat",
  isSharedChatSpace: true
};

describe("readSessionMoveOutcome", () => {
  it("reads a move with what did not come along", () => {
    const outcome = readSessionMoveOutcome(
      ok({
        success: true,
        sessionId: "s1",
        projectId: "garden",
        projectRoot: "/data/garden",
        movedFiles: true,
        droppedFolders: ["/home/a/data"],
        keptFilesLeft: ["library/report.md"]
      })
    );
    expect(outcome).toEqual({
      kind: "moved",
      result: {
        sessionId: "s1",
        projectId: "garden",
        projectRoot: "/data/garden",
        droppedFolders: ["/home/a/data"],
        keptFilesLeft: ["library/report.md"]
      }
    });
  });

  it.each([
    ["unavailable", "The runtime cannot move chats right now."],
    ["session_not_found", "This chat no longer exists."],
    ["not_a_chat", "Only chats can be moved to a project."],
    ["project_not_found", "That project no longer exists."],
    [
      "session_running",
      "This chat is still running. Stop it or wait until it finishes, then move it."
    ],
    [
      "session_waiting",
      "This chat is waiting for your answer or approval. Answer it first, then move it."
    ],
    ["session_incognito", "Incognito chats are never saved, so they cannot be moved."],
    ["design_project", "Designs belong to the Design tab and cannot be moved here."],
    ["same_project", "The chat is already in this project."],
    ["target_exists", "That project already holds a folder for this chat, so nothing was moved."],
    ["move_failed", "The chat could not be moved. Nothing was changed."]
  ])("words the refusal %s", (code, text) => {
    expect(readSessionMoveOutcome(ok({ success: false, code, error: "raw" }))).toEqual({
      kind: "refused",
      text
    });
  });

  it("shows the runtime's sentence for a code it does not know, and a transport error as is", () => {
    expect(moveRefusalText("newer_code", "Disk is full.")).toBe("Disk is full.");
    expect(moveRefusalText("newer_code", "")).toBe("The chat could not be moved.");
    expect(readSessionMoveOutcome({ kind: "transportError", id: "1", message: "offline" })).toEqual(
      { kind: "refused", text: "offline" }
    );
  });
});

describe("movedText", () => {
  it("names the target, the folders left behind and the files that stayed", () => {
    expect(
      movedText(garden, shared, {
        droppedFolders: ["/home/a/data", "C:\\work\\notes"],
        keptFilesLeft: ["library/report.md"]
      })
    ).toBe(
      "Moved to Garden · Folder access not carried over: data, notes · Stayed in Chats: report.md"
    );
  });

  it("calls the shared space Chats and falls back for an unknown source", () => {
    expect(movedText(shared, null, { droppedFolders: [], keptFilesLeft: [] })).toBe(
      "Moved to Chats"
    );
    expect(movedText(garden, null, { droppedFolders: [], keptFilesLeft: ["library/a.md"] })).toBe(
      "Moved to Garden · Stayed in the previous project: a.md"
    );
  });
});

describe("moveTargets / params", () => {
  it("lists the other projects pinned then recent, the shared space last", () => {
    const targets = moveTargets(
      [
        shared,
        { id: "old", name: "Old", updatedAt: 1 },
        { id: "new", name: "New", updatedAt: 9 },
        { id: "pin", name: "Pin", pinned: true, updatedAt: 0 },
        { id: "src", name: "Source" },
        { id: "d", name: "Design", design: {} as never }
      ],
      "src"
    );
    expect(targets.map((project) => project.id)).toEqual(["pin", "new", "old", "default-chat"]);
    expect(moveTargets([shared, garden], "default-chat").map((p) => p.id)).toEqual(["garden"]);
  });

  it("sends copyMemories only when asked", () => {
    expect(moveSessionParams("s", "p", false)).toEqual({ sessionId: "s", projectId: "p" });
    expect(moveSessionParams("s", "p", true)).toEqual({
      sessionId: "s",
      projectId: "p",
      copyMemories: true
    });
  });
});
