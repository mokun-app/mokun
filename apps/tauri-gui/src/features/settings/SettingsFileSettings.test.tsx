// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SettingsFileSettings } from "./SettingsFileSettings.js";

vi.mock("../../infrastructure/export/download-file.js", () => ({
  saveTextFile: vi.fn().mockResolvedValue("saved")
}));

describe("SettingsFileSettings", () => {
  it("exports the settings with secrets redacted", async () => {
    const { saveTextFile } = await import("../../infrastructure/export/download-file.js");
    const actions = {
      load: vi.fn().mockResolvedValue({ providerApiKey: "secret", maxTurns: 9 }),
      importSettings: vi.fn().mockResolvedValue(undefined)
    };
    render(<SettingsFileSettings mode="light" actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /Export Settings/i }));
    await waitFor(() => expect(saveTextFile).toHaveBeenCalled());
    const exported = vi.mocked(saveTextFile).mock.calls[0]?.[0];
    expect(exported?.content).toContain('"providerApiKey": ""');
    expect(exported?.content).not.toContain("secret");
    expect((await screen.findByRole("status")).textContent).toBeTruthy();
  });
});
