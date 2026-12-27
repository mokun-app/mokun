/**
 * The write of a few settings, for every client that imports this: `patchSettings`, and for a
 * runtime that does not know it the older `updateSettings` with the whole record.
 */

import { isUnknownMethod } from "../domain/design-setup.js";
import { requireDone, type CommandOutcome } from "./command-outcome.js";

export interface SettingsWritePort {
  command: (method: string, params?: unknown) => Promise<CommandOutcome>;
}

/** The scope parameters both methods take. */
export interface SettingsWriteParams {
  replaceAllowedCommands?: boolean;
  clearOverrides?: string[];
}

/** `whole` is read only for the older runtime: the record as it stands after the change. */
export async function writeSettingsPatch(
  port: SettingsWritePort,
  patch: Record<string, unknown>,
  whole: () => Record<string, unknown> | Promise<Record<string, unknown>>,
  params: SettingsWriteParams = {}
): Promise<void> {
  const outcome = await port.command("patchSettings", { patch, ...params });
  if (
    outcome.kind === "refused" &&
    isUnknownMethod({ error: outcome.reason, reason: outcome.cause })
  ) {
    requireDone(await port.command("updateSettings", { settings: await whole(), ...params }));
    return;
  }
  requireDone(outcome);
}
