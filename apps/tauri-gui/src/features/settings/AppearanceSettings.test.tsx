// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetChatAppearancePrefsForTests } from "../chat/chat-appearance-prefs.js";
import { AppearanceSettings } from "./AppearanceSettings.js";

afterEach(resetChatAppearancePrefsForTests);

describe("AppearanceSettings", () => {
  it("leaves language to General and the place lookup to Web & browser", () => {
    render(
      <AppearanceSettings
        mode="light"
        themePreference="system"
        onSelectTheme={vi.fn()}
        settingsActions={{ load: async () => ({}), save: vi.fn() }}
      />
    );
    expect(screen.getByRole("switch", { name: "Desk pet" })).toBeTruthy();
    expect(screen.queryByText("Language")).toBeNull();
    expect(screen.queryByText("Look up places online")).toBeNull();
  });

  it("saves nothing while there is no record to save over", async () => {
    const save = vi.fn();
    const load = vi.fn(async () => null);
    render(
      <AppearanceSettings
        mode="light"
        themePreference="system"
        onSelectTheme={vi.fn()}
        settingsActions={{ load, save }}
      />
    );
    await waitFor(() => expect(load).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("switch", { name: "Desk pet" }));
    expect(save).not.toHaveBeenCalled();
  });
});
