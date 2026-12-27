import type { AppSettings } from "../../settings/app-settings.js";
import {
  reviewAllowedCommands,
  type AllowedCommandEntry
} from "../../tools/shell/shell-allowlist-review.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

type ActionResult = { success: boolean; reason?: string };

function cleanPrefixes(prefixes: string[] | undefined): string[] {
  return Array.from(
    new Set(
      (Array.isArray(prefixes) ? prefixes : []).map((prefix) => prefix.trim()).filter(Boolean)
    )
  );
}

const UNAVAILABLE: ActionResult = { success: false, reason: "settings update unavailable" };

/** `current` with every prefix on its allow list; the same object when all already are. */
function withAllowedCommands(current: AppSettings, prefixes: string[]): AppSettings {
  const merged = [...(current.allowedCommands ?? [])];
  for (const prefix of prefixes) {
    if (!merged.includes(prefix)) merged.push(prefix);
  }
  return merged.length === (current.allowedCommands ?? []).length
    ? current
    : { ...current, allowedCommands: merged };
}

export async function addAllowedCommand(
  deps: Pick<IpcServerDeps, "changeSettings">,
  params: unknown
): Promise<ActionResult> {
  const { prefix } = params as { prefix: string };
  if (!prefix?.trim()) return { success: false, reason: "empty prefix" };
  if (!deps.changeSettings) return UNAVAILABLE;
  await deps.changeSettings((current) => withAllowedCommands(current, [prefix.trim()]));
  return { success: true };
}

export async function addAllowedCommands(
  deps: Pick<IpcServerDeps, "changeSettings">,
  params: unknown
): Promise<ActionResult> {
  const cleaned = cleanPrefixes((params as { prefixes?: string[] }).prefixes);
  if (cleaned.length === 0) return { success: false, reason: "empty prefixes" };
  if (!deps.changeSettings) return UNAVAILABLE;
  await deps.changeSettings((current) => withAllowedCommands(current, cleaned));
  return { success: true };
}

export function allowMcpTools(
  deps: Pick<IpcServerDeps, "addMcpAllowedTools">,
  params: unknown
): ActionResult {
  const cleaned = cleanPrefixes((params as { toolNames?: string[] }).toolNames);
  if (cleaned.length === 0) return { success: false, reason: "empty tool names" };
  deps.addMcpAllowedTools?.(cleaned);
  return { success: true };
}

export async function removeAllowedCommands(
  deps: Pick<IpcServerDeps, "changeSettings">,
  params: unknown
): Promise<ActionResult> {
  const cleaned = cleanPrefixes((params as { prefixes?: string[] }).prefixes);
  if (cleaned.length === 0) return { success: false, reason: "empty prefixes" };
  if (!deps.changeSettings) return UNAVAILABLE;
  const toRemove = new Set(cleaned);
  await deps.changeSettings(
    (current) => ({
      ...current,
      allowedCommands: (current.allowedCommands ?? []).filter((prefix) => !toRemove.has(prefix))
    }),
    { replaceAllowedCommands: true }
  );
  return { success: true };
}

export function listAllowedCommands(deps: Pick<IpcServerDeps, "getSettings">): {
  commands: AllowedCommandEntry[];
} {
  if (!deps.getSettings) throw new Error("Settings are not available in this runtime");
  return { commands: reviewAllowedCommands(deps.getSettings().allowedCommands ?? []) };
}
