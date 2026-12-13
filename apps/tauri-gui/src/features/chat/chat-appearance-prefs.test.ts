// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CHAT_FONT_SIZE,
  getChatAppearancePrefs,
  hydrateChatAppearancePrefs,
  patchChatAppearancePrefs,
  resetChatAppearancePrefsForTests,
  stepChatFontSize
} from "./chat-appearance-prefs.js";

afterEach(() => {
  vi.unstubAllGlobals();
  try {
    window.localStorage?.clear();
  } catch {
    // Node environment without Storage.
  }
  resetChatAppearancePrefsForTests();
});

describe("stepChatFontSize", () => {
  it("steps one point, clamps at the ends and resets to the default", () => {
    patchChatAppearancePrefs({ chatFontSize: 21 });
    expect(stepChatFontSize("in").chatFontSize).toBe(22);
    expect(stepChatFontSize("in").chatFontSize).toBe(22);
    patchChatAppearancePrefs({ chatFontSize: 12 });
    expect(stepChatFontSize("out").chatFontSize).toBe(11);
    expect(stepChatFontSize("out").chatFontSize).toBe(11);
    expect(stepChatFontSize("reset").chatFontSize).toBe(DEFAULT_CHAT_FONT_SIZE);
  });
});

describe("chat-appearance-prefs", () => {
  it("persists reveal mode and font size for the live transcript", () => {
    patchChatAppearancePrefs({ chatStreamRevealMode: "instant", chatFontSize: 16 });
    expect(getChatAppearancePrefs()).toEqual({
      chatFontSize: 16,
      chatStreamRevealMode: "instant",
      chatToolDensity: "standard",
      companionPetEnabled: false,
      mapLookupOnline: true,
      notificationLevel: "all"
    });
  });

  it("mirrors the online place lookup toggle, default on", () => {
    expect(getChatAppearancePrefs().mapLookupOnline).toBe(true);
    hydrateChatAppearancePrefs({ mapLookupOnline: false });
    expect(getChatAppearancePrefs().mapLookupOnline).toBe(false);
    hydrateChatAppearancePrefs({ mapLookupOnline: "no" });
    expect(getChatAppearancePrefs().mapLookupOnline).toBe(false);
  });

  it("mirrors the runtime notification level and reads unknown values as the default", () => {
    hydrateChatAppearancePrefs({ notificationLevel: "important" });
    expect(getChatAppearancePrefs().notificationLevel).toBe("important");
    hydrateChatAppearancePrefs({ notificationLevel: "loud" });
    expect(getChatAppearancePrefs().notificationLevel).toBe("all");
  });

  it("hydrates and persists the desk pet toggle", () => {
    // jsdom under recent Node has no `localStorage`; stub a per-test store.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      clear: () => store.clear()
    });
    hydrateChatAppearancePrefs({ companionPetEnabled: true });
    expect(getChatAppearancePrefs().companionPetEnabled).toBe(true);
    resetChatAppearancePrefsForTests();
    expect(getChatAppearancePrefs().companionPetEnabled).toBe(true);
  });

  it("hydrates reveal mode from runtime settings", () => {
    hydrateChatAppearancePrefs({ chatStreamRevealMode: "instant" });
    expect(getChatAppearancePrefs().chatStreamRevealMode).toBe("instant");
  });

  it("returns a stable snapshot until patched", () => {
    const first = getChatAppearancePrefs();
    const second = getChatAppearancePrefs();
    expect(first).toBe(second);
  });
});
