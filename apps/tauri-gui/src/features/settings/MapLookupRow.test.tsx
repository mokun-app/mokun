// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getChatAppearancePrefs,
  resetChatAppearancePrefsForTests
} from "../chat/chat-appearance-prefs.js";
import { MapLookupRow } from "./MapLookupRow.js";

afterEach(resetChatAppearancePrefsForTests);

describe("MapLookupRow", () => {
  it("is on by default and saves the switch to the runtime settings", () => {
    const onSave = vi.fn();
    render(<MapLookupRow mode="light" settings={{}} onSave={onSave} />);
    const toggle = screen.getByRole("switch", { name: "Look up places online" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByText(
        "Shows a map for places in answers. Place names are sent to OpenStreetMap (Windows, Linux) or Apple Maps (Mac)."
      )
    ).toBeTruthy();
    fireEvent.click(toggle);
    expect(onSave).toHaveBeenCalledWith({ mapLookupOnline: false });
    expect(getChatAppearancePrefs().mapLookupOnline).toBe(false);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("follows the runtime value when it is off", async () => {
    render(<MapLookupRow mode="light" settings={{ mapLookupOnline: false }} onSave={vi.fn()} />);
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Look up places online" }).getAttribute("aria-checked")
      ).toBe("false")
    );
  });
});
