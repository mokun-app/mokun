import { describe, expect, it, vi } from "vitest";

import { commandOutcomeOf, type CommandOutcome } from "./command-outcome.js";
import { writeSettingsPatch } from "./settings-write.js";
import { isUnknownMethod } from "../domain/design-setup.js";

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

  it("falls back by the runtime's cause, whatever the refusal says", async () => {
    const coded: CommandOutcome = {
      kind: "refused",
      reason: "no such method",
      unknown: false,
      cause: "unknown_action"
    };
    const command = vi.fn(async (method: string) => (method === "patchSettings" ? coded : done));
    await writeSettingsPatch({ command }, { themeId: "dark" }, () => ({ themeId: "dark" }));
    expect(command).toHaveBeenLastCalledWith("updateSettings", {
      settings: { themeId: "dark" }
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

describe("the runtime's reason on a refusal", () => {
  it("is the outcome's cause and overrules the text", () => {
    const outcome = commandOutcomeOf({
      kind: "envelopeError",
      id: "1",
      code: 409,
      message: "Unknown action: x",
      reason: "session_not_open"
    });
    expect(outcome).toMatchObject({ kind: "refused", cause: "session_not_open" });
    expect(isUnknownMethod({ error: "Unknown action: x", reason: "session_not_open" })).toBe(false);
    expect(isUnknownMethod({ error: "Method not here", reason: "unknown_action" })).toBe(true);
    expect(isUnknownMethod({ error: "Unknown action: x" })).toBe(true);
  });
});
