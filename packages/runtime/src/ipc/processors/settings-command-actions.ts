import type { AppSettings } from "../../settings/app-settings.js";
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

type AllowDeps = Pick<
  IpcServerDeps,
  "changeSettings" | "allowShippedEverywhere" | "standingGrants"
>;

/** The user named these prefixes: for one project, or on the list for all, where a shipped one now answers everywhere. */
export async function addAllowedCommands(deps: AllowDeps, params: unknown): Promise<ActionResult> {
  const { prefixes, ...place } = params as {
    prefixes?: string[];
    scope?: "global" | "project";
    toolCallId?: string;
    workspaceRoot?: string;
  };
  const cleaned = cleanPrefixes(prefixes);
  if (cleaned.length === 0) return { success: false, reason: "empty prefixes" };
  if (place.scope === "project") {
    if (!deps.standingGrants) return UNAVAILABLE;
    const project = deps.standingGrants.projectOf(place);
    if (project === undefined) return UNAVAILABLE;
    deps.standingGrants.allowInProject(project, cleaned);
    return { success: true };
  }
  if (!deps.changeSettings) return UNAVAILABLE;
  deps.allowShippedEverywhere?.(cleaned);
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
