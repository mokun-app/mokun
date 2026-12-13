// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { initialAppShell } from "../application/app-shell-store.js";
import {
  shellChatDestinationLeft,
  shellChatDestinationOpened
} from "../application/chat-destination.js";
import { useGuardedShell } from "./use-guarded-shell.js";

function setup() {
  return renderHook(() => {
    const [shell, raw] = useState(() => shellChatDestinationOpened(initialAppShell(), "agents"));
    return { shell, guarded: useGuardedShell(shell, raw) };
  });
}

describe("useGuardedShell", () => {
  it("applies every move while no page has unsaved work", () => {
    const { result } = setup();
    act(() => result.current.guarded.setShell((prev) => shellChatDestinationLeft(prev)));
    expect(result.current.shell.chatDestination).toBeNull();
    expect(result.current.guarded.held).toBeNull();
  });

  it("lets the editor go to another page, which keeps it", () => {
    const { result } = setup();
    act(() => void result.current.guarded.guard.register(() => true));
    act(() => result.current.guarded.setShell((prev) => shellChatDestinationLeft(prev)));
    expect(result.current.shell.chatDestination).toBeNull();
    expect(result.current.guarded.held).toBeNull();
  });

  it("holds a project switch until discard, and drops it on keep editing", () => {
    const { result } = setup();
    const switchProject = (prev: ReturnType<typeof initialAppShell>) => ({
      ...prev,
      chatProjectRoot: "/elsewhere"
    });
    act(() => void result.current.guarded.guard.register(() => true));
    act(() => result.current.guarded.setShell(switchProject));
    expect(result.current.shell.chatProjectRoot).toBeNull();
    expect(result.current.guarded.held).toBe("agents");

    act(() => result.current.guarded.keepEditing());
    expect(result.current.guarded.held).toBeNull();
    expect(result.current.shell.chatProjectRoot).toBeNull();

    act(() => result.current.guarded.setShell(switchProject));
    act(() => result.current.guarded.discard());
    expect(result.current.shell.chatProjectRoot).toBe("/elsewhere");
    expect(result.current.guarded.held).toBeNull();
  });

  it("lets moves that stay on the page through", () => {
    const { result } = setup();
    act(() => void result.current.guarded.guard.register(() => true));
    act(() => result.current.guarded.setShell((prev) => ({ ...prev, browserOpen: true })));
    expect(result.current.shell.browserOpen).toBe(true);
    expect(result.current.guarded.held).toBeNull();
  });

  it("stops asking once the page unregisters", () => {
    const { result } = setup();
    let stop = () => {};
    act(() => {
      stop = result.current.guarded.guard.register(() => true);
    });
    act(() => stop());
    act(() => result.current.guarded.setShell((prev) => shellChatDestinationLeft(prev)));
    expect(result.current.shell.chatDestination).toBeNull();
  });
});
