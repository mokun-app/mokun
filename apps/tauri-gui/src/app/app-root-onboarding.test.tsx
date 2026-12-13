// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { FakeTransport } from "../test/fake-runtime.js";
import { AppRoot } from "./AppRoot.js";
import { uiText } from "../i18n/ui-text.js";
import { requestOnboarding } from "../application/onboarding-store.js";
import {
  deliverLaunchIntent,
  subscribeLaunchIntents,
  type LaunchIntent
} from "../application/launch-intent.js";
import { readLaunchIntent, clearLaunchIntent } from "../application/launch-intent.js";
import { useOnboardingRoot } from "./use-onboarding-root.js";

describe("onboarding asked for with a workspace open", () => {
  it("opens over the live shell and never unmounts it", async () => {
    Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
    const fake = new FakeTransport("onboarding-over-shell");
    fake.respondOk("listSessions", () => ({ sessions: [] }));
    fake.respondOk("listProjects", () => ({
      projects: [
        { id: "default-chat", name: "Chats", workspaceRoot: "/tmp/chats", isSharedChatSpace: true }
      ],
      designFolders: []
    }));
    render(<AppRoot transport={fake} workspaceRoot="/tmp/mokun-onboarding" workspaceName="Demo" />);
    const codeTab = await screen.findByRole("radio", { name: /^Code/ });
    await waitFor(() => expect(fake.methodsCalled("listSessions")).toHaveLength(1));
    const connects = fake.methodsCalled("listSessions").length;

    act(() => requestOnboarding());

    await screen.findByRole("button", { name: uiText("onboarding.skipSetup") });
    expect(screen.getByRole("radio", { name: /^Code/, hidden: true })).toBe(codeTab);
    expect(document.body.contains(codeTab)).toBe(true);
    expect(fake.methodsCalled("listSessions")).toHaveLength(connects);
  });

  it("keeps the app inert, traps Tab and closes on Escape while open", async () => {
    Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
    const fake = new FakeTransport("onboarding-modal");
    fake.respondOk("listSessions", () => ({ sessions: [] }));
    fake.respondOk("listProjects", () => ({
      projects: [
        { id: "default-chat", name: "Chats", workspaceRoot: "/tmp/chats", isSharedChatSpace: true }
      ],
      designFolders: []
    }));
    render(<AppRoot transport={fake} workspaceRoot="/tmp/mokun-onboarding" workspaceName="Demo" />);
    const codeTab = await screen.findByRole("radio", { name: /^Code/ });
    act(() => requestOnboarding());
    const skip = await screen.findByRole("button", { name: uiText("onboarding.skipSetup") });
    const dialog = screen.getByRole("dialog", { name: uiText("onboarding.welcome.title") });
    expect(codeTab.closest("[inert]")).not.toBeNull();
    expect(dialog.closest("[inert]")).toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    skip.focus();
    for (let i = 0; i < 12; i += 1) {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: uiText("onboarding.welcome.title") })).toBeNull()
    );
    expect(codeTab.closest("[inert]")).toBeNull();
  });

  it("persists an intent nobody is listening for", () => {
    clearLaunchIntent();
    const launchers = {
      openCodeStart: () => {},
      openChat: async () => {},
      hasWorkspace: true,
      codeReady: true
    };
    const { result } = renderHook(() => useOnboardingRoot("off", launchers));
    act(() => result.current.finish({ kind: "space", surface: "chat", prompt: "Kept" }));
    expect(readLaunchIntent()).toEqual({ composerSeed: "Kept" });
    clearLaunchIntent();
  });

  it("switches to the exit's surface before the seed lands", () => {
    const taken: LaunchIntent[] = [];
    const off = subscribeLaunchIntents((intent) => taken.push(intent));
    const launchers = {
      openCodeStart: () => {},
      openChat: async () => {},
      hasWorkspace: true,
      codeReady: true
    };
    const { result } = renderHook(() => useOnboardingRoot("off", launchers));
    act(() => result.current.finish({ kind: "space", surface: "design", prompt: "Sketch" }));
    off();
    expect(taken).toEqual([{ composerSeed: "Sketch", surface: "design" }]);
  });

  it("hands a Try-one prompt to the mounted shell", () => {
    const taken: LaunchIntent[] = [];
    const off = subscribeLaunchIntents((intent) => taken.push(intent));
    const launchers = {
      openCodeStart: () => {},
      openChat: async () => {},
      hasWorkspace: true,
      codeReady: true
    };
    const { result } = renderHook(() => useOnboardingRoot("off", launchers));
    act(() => result.current.finish({ kind: "space", surface: "chat", prompt: "Try this" }));
    off();
    expect(taken).toEqual([{ composerSeed: "Try this", surface: "chat" }]);
  });

  it("seeds the composer without a remount", async () => {
    Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
    const fake = new FakeTransport("onboarding-intents");
    fake.respondOk("listSessions", () => ({ sessions: [] }));
    fake.respondOk("listProjects", () => ({
      projects: [
        { id: "default-chat", name: "Chats", workspaceRoot: "/tmp/chats", isSharedChatSpace: true }
      ],
      designFolders: []
    }));
    render(<AppRoot transport={fake} workspaceRoot="/tmp/mokun-onboarding" workspaceName="Demo" />);
    const codeTab = await screen.findByRole("radio", { name: /^Code/ });
    act(() => {
      deliverLaunchIntent({ composerSeed: "Try this" });
    });
    await waitFor(() => expect(screen.getByDisplayValue("Try this")).toBeTruthy());
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    expect(screen.getByRole("radio", { name: /^Code/ })).toBe(codeTab);
  });
});
