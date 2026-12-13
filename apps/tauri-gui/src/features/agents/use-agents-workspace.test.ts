// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { blankAgentDraft } from "../../domain/agent-editor.js";
import {
  draftSnapshot,
  useAgentsWorkspace,
  type EditorSnapshot,
  type Screen
} from "./use-agents-workspace.js";

const screen: Screen = {
  kind: "edit",
  key: 1,
  draft: blankAgentDraft("project"),
  original: null
};

const snapshot = (edited: boolean): EditorSnapshot => {
  const draft = blankAgentDraft("project");
  return {
    draft: edited ? { ...draft, prompt: "typed" } : draft,
    baseline: draftSnapshot(draft),
    savedHandle: null,
    locked: false,
    loadedDigest: undefined,
    dryTarget: null,
    highlight: []
  };
};

describe("useAgentsWorkspace dirty probe", () => {
  it("still sees unsaved edits of an editor parked behind another page", () => {
    const { result } = renderHook(() => useAgentsWorkspace());
    act(() => result.current.show(screen));
    expect(result.current.isDirty()).toBe(false);
    act(() => result.current.setDirty(true));
    expect(result.current.isDirty()).toBe(true);
    // The page unmounts: the editor reports clean on its way out and parks its edits.
    act(() => result.current.setDirty(false));
    act(() => result.current.parkingFor(1).park(snapshot(true)));
    expect(result.current.isDirty()).toBe(true);
    // Showing another screen drops the parked editor, and with it the question.
    act(() => result.current.show({ kind: "overview" }));
    expect(result.current.isDirty()).toBe(false);
  });

  it("is clean when the parked editor has nothing unsaved", () => {
    const { result } = renderHook(() => useAgentsWorkspace());
    act(() => result.current.show(screen));
    act(() => result.current.parkingFor(1).park(snapshot(false)));
    expect(result.current.isDirty()).toBe(false);
  });
});
