import { describe, expect, it, vi } from "vitest";

import { commandOutcomeOf, type CommandOutcome } from "./command-outcome.js";
import { writeSettingsPatch } from "./settings-write.js";

const done: CommandOutcome = { kind: "done", result: { success: true } };
const unknownMethod = commandOutcomeOf({
  kind: "envelopeError",
  id: "1",
  code: 404,
  message: "Unknown action: patchSettings"
});

describe("writeSettingsPatch", () => {
  it("sends the patch with its parameters and reads no record", async () => {
    const command = vi.fn(async () => done);
    const whole = vi.fn(() => ({}));
    await writeSettingsPatch({ command }, { themeId: "dark" }, whole, {
      clearOverrides: ["skillsEnabled"]
    });
    expect(command.mock.calls).toEqual([
      ["patchSettings", { patch: { themeId: "dark" }, clearOverrides: ["skillsEnabled"] }]
    ]);
    expect(whole).not.toHaveBeenCalled();
  });

  it("writes the whole record for a runtime that does not know the method", async () => {
    const command = vi.fn(async (method: string) =>
      method === "patchSettings" ? unknownMethod : done
    );
    await writeSettingsPatch(
      { command },
      { themeId: "dark" },
      () => ({ themeId: "dark", provider: "depot" }),
      { replaceAllowedCommands: true }
    );
    expect(command).toHaveBeenLastCalledWith("updateSettings", {
      settings: { themeId: "dark", provider: "depot" },
      replaceAllowedCommands: true
    });
  });

  it("does not fall back on any other refusal", async () => {
    const command = vi.fn(async (): Promise<CommandOutcome> => ({
      kind: "refused",
      reason: "themeId has the wrong type",
      unknown: false
    }));
    await expect(writeSettingsPatch({ command }, { themeId: 1 }, () => ({}))).rejects.toThrow(
      "wrong type"
    );
    expect(command).toHaveBeenCalledTimes(1);
  });
});
