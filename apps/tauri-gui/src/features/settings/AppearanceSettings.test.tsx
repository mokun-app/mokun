// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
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
});
