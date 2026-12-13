// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getChatAppearancePrefs,
  resetChatAppearancePrefsForTests
} from "../chat/chat-appearance-prefs.js";
import { AppearanceSettings } from "./AppearanceSettings.js";

afterEach(resetChatAppearancePrefsForTests);

function renderSettings(loaded: Record<string, unknown>): ReturnType<typeof vi.fn> {
  const save = vi.fn().mockResolvedValue(undefined);
  render(
    <AppearanceSettings
      mode="light"
      themePreference="system"
      onSelectTheme={vi.fn()}
      settingsActions={{ load: async () => loaded, save }}
    />
  );
  return save;
}

describe("AppearanceSettings online place lookup", () => {
  it("is on by default and saves the switch to the runtime settings", async () => {
    const save = renderSettings({});
    const toggle = screen.getByRole("switch", { name: "Look up places online" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByText(
        "Shows a map for places in answers. Place names are sent to OpenStreetMap (Windows, Linux) or Apple Maps (Mac)."
      )
    ).toBeTruthy();
    fireEvent.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledWith({ mapLookupOnline: false }));
    expect(getChatAppearancePrefs().mapLookupOnline).toBe(false);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("follows the runtime value when it is off", async () => {
    renderSettings({ mapLookupOnline: false });
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Look up places online" }).getAttribute("aria-checked")
      ).toBe("false")
    );
  });
});
