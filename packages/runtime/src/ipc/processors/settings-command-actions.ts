import type { IpcServerDeps } from "../ipc-server-deps.js";

type ActionResult = { success: boolean; reason?: string };

function cleanPrefixes(prefixes: string[] | undefined): string[] {
  return Array.from(
    new Set(
      (Array.isArray(prefixes) ? prefixes : []).map((prefix) => prefix.trim()).filter(Boolean)
    )
  );
}

export async function addAllowedCommand(
  deps: IpcServerDeps,
  params: unknown
): Promise<ActionResult> {
  const { prefix } = params as { prefix: string };
  if (!prefix?.trim()) return { success: false, reason: "empty prefix" };
  const currentSettings = deps.getSettings?.();
  if (!currentSettings || !deps.updateSettings) {
    return { success: false, reason: "settings update unavailable" };
  }
  const existing = currentSettings.allowedCommands ?? [];
  if (!existing.includes(prefix.trim())) {
    await deps.updateSettings({
      ...currentSettings,
      allowedCommands: [...existing, prefix.trim()]
    });
  }
  return { success: true };
}

export async function addAllowedCommands(
  deps: IpcServerDeps,
  params: unknown
): Promise<ActionResult> {
  const cleaned = cleanPrefixes((params as { prefixes?: string[] }).prefixes);
  if (cleaned.length === 0) return { success: false, reason: "empty prefixes" };
  const currentSettings = deps.getSettings?.();
  if (!currentSettings || !deps.updateSettings) {
    return { success: false, reason: "settings update unavailable" };
  }
  const merged = [...(currentSettings.allowedCommands ?? [])];
  for (const prefix of cleaned) {
    if (!merged.includes(prefix)) merged.push(prefix);
  }
  await deps.updateSettings({ ...currentSettings, allowedCommands: merged });
  return { success: true };
}

export function allowMcpTools(deps: IpcServerDeps, params: unknown): ActionResult {
  const cleaned = cleanPrefixes((params as { toolNames?: string[] }).toolNames);
  if (cleaned.length === 0) return { success: false, reason: "empty tool names" };
  deps.addMcpAllowedTools?.(cleaned);
  return { success: true };
}

export async function removeAllowedCommands(
  deps: IpcServerDeps,
  params: unknown
): Promise<ActionResult> {
  const cleaned = cleanPrefixes((params as { prefixes?: string[] }).prefixes);
  if (cleaned.length === 0) return { success: false, reason: "empty prefixes" };
  const currentSettings = deps.getSettings?.();
  if (!currentSettings || !deps.updateSettings) {
    return { success: false, reason: "settings update unavailable" };
  }
  const toRemove = new Set(cleaned);
  const nextAllowed = (currentSettings.allowedCommands ?? []).filter(
    (prefix) => !toRemove.has(prefix)
  );
  await deps.updateSettings(
    { ...currentSettings, allowedCommands: nextAllowed },
    { replaceAllowedCommands: true }
  );
  return { success: true };
}
