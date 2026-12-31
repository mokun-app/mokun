// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { INITIAL_APP_SHELL, type AppShellState } from "../application/app-shell-store.js";
import { chatChanges } from "../application/changes-review.js";
import { useChangesSlot } from "./use-changes-slot.js";

describe("useChangesSlot", () => {
  it("toggles the column, at the uncommitted files when no answer changed any", () => {
    const { result } = renderHook(() => {
      const [shell, setShell] = useState<AppShellState>(() => ({
        ...INITIAL_APP_SHELL,
        canvasSessionId: "chat-1"
      }));
      return { shell, slot: useChangesSlot(setShell, "chat-1") };
    });
    act(() => result.current.slot.toggle());
    expect(result.current.shell.changesChat).toBe("chat-1");
    expect(chatChanges("chat-1").scope).toBe("uncommitted");
    act(() => result.current.slot.toggle());
    expect(result.current.shell.changesChat).toBeNull();
  });
});
