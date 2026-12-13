import { describe, expect, it } from "vitest";
import { resolveShellLayout } from "./derived/shell-layout.js";
import {
  INITIAL_APP_SHELL,
  shellCanvasOpened,
  shellInspectorModeSet,
  shellLayoutInput,
  shellSurfaceSelected
} from "./app-shell-store.js";
import {
  inspectorOpensAsPeek,
  inspectorPeekSettled,
  inspectorPeekShows,
  withInspectorPeek
} from "./inspector-peek.js";

describe("inspector peek", () => {
  it("shows for the conversation that was opened by hand and for no other", () => {
    expect(inspectorPeekShows("s1", "s1")).toBe(true);
    expect(inspectorPeekShows("s1", "s2")).toBe(false);
    expect(inspectorPeekShows(null, "s1")).toBe(false);
  });

  it("follows a new chat to the session it receives, then belongs to that session", () => {
    expect(inspectorPeekShows("", "s1")).toBe(true);
    const followed = inspectorPeekSettled("", "s1");
    expect(followed).toBe("s1");
    expect(inspectorPeekShows(followed, "s2")).toBe(false);
  });

  it("ends when another conversation takes over", () => {
    expect(inspectorPeekSettled("s1", "s2")).toBeNull();
    expect(inspectorPeekSettled("s1", "s1")).toBe("s1");
    expect(inspectorPeekSettled(null, "s1")).toBeNull();
  });

  it("opens by hand as a peek only under the Chat tab's own policy", () => {
    const chat = shellSurfaceSelected(INITIAL_APP_SHELL, "chat");
    expect(inspectorOpensAsPeek(chat)).toBe(true);
    expect(inspectorOpensAsPeek(shellInspectorModeSet(chat, "hidden"))).toBe(true);
    expect(inspectorOpensAsPeek(shellInspectorModeSet(chat, "shown"))).toBe(false);
    expect(inspectorOpensAsPeek(shellSurfaceSelected(INITIAL_APP_SHELL, "code"))).toBe(false);
    expect(inspectorOpensAsPeek({ ...chat, designTab: true })).toBe(false);
  });

  it("shows an empty chat's inspector while the peek holds, without touching the stored policy", () => {
    const chat = shellInspectorModeSet(shellSurfaceSelected(INITIAL_APP_SHELL, "chat"), "hidden");
    const closed = resolveShellLayout(shellLayoutInput(chat, 1600, false));
    expect(closed.showsRightInspector).toBe(false);
    const auto = shellInspectorModeSet(chat, "auto");
    expect(resolveShellLayout(shellLayoutInput(auto, 1600, false)).showsRightInspector).toBe(false);
    const peeked = withInspectorPeek(auto, true);
    expect(resolveShellLayout(shellLayoutInput(peeked, 1600, false)).showsRightInspector).toBe(
      true
    );
    expect(auto.inspectorMode).toBe("auto");
    expect(withInspectorPeek(auto, false)).toBe(auto);
  });

  it("keeps the peeked inspector beside an open canvas", () => {
    const auto = shellCanvasOpened(shellSurfaceSelected(INITIAL_APP_SHELL, "chat"), "s1");
    expect(resolveShellLayout(shellLayoutInput(auto, 1600, false)).showsRightInspector).toBe(false);
    const peeked = withInspectorPeek(auto, true);
    expect(resolveShellLayout(shellLayoutInput(peeked, 1600, false)).showsRightInspector).toBe(
      true
    );
  });

  it("leaves a stored policy other than auto alone", () => {
    const hidden = shellInspectorModeSet(shellSurfaceSelected(INITIAL_APP_SHELL, "chat"), "hidden");
    expect(withInspectorPeek(hidden, true)).toBe(hidden);
  });
});
