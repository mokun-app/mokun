/**
 * What the settings page shows about the shell allowlist: where a prefix comes
 * from, and which of the user's own never answer an ask. Those are only named
 * here; the user confirms what is removed.
 */

import { defaultSettings } from "../../settings/default-settings.js";
import { isShellCommandAllowed } from "./shell-allowlist-policy.js";

export type AllowedCommandEntry = {
  prefix: string;
  origin: "shipped" | "user";
  /** `unusable`: no command is ever covered by it. `covered`: other prefixes of the user already allow it. */
  cleanup?: "unusable" | "covered";
  /** The one prefix that does; absent when only several together do. */
  coveredBy?: string;
};

/**
 * Text no command starts with: markup and redirections, closing brackets,
 * operators, and JSON. A shell group `{ …; }` and a test `[ … ]` / `[[ … ]]`
 * have a space after the bracket.
 */
const NOT_A_COMMAND_START = /^(?:[<>)}\];&|]|\{\S|\[(?!\[?(?:\s|$)))/;

function coversNothing(prefix: string): boolean {
  return NOT_A_COMMAND_START.test(prefix) || !isShellCommandAllowed(prefix, [prefix]);
}

/** `alsoAllowed`: prefixes of a wider list that apply beside `allowedCommands` (the app's, for a project's). */
export function reviewAllowedCommands(
  allowedCommands: readonly string[],
  alsoAllowed: readonly string[] = []
): AllowedCommandEntry[] {
  const shipped = new Set(defaultSettings.allowedCommands);
  const own = allowedCommands.filter((prefix) => !shipped.has(prefix));
  const wider = alsoAllowed.filter((prefix) => !shipped.has(prefix));
  const usable = own.filter((prefix) => !coversNothing(prefix));
  return allowedCommands.map((prefix): AllowedCommandEntry => {
    if (shipped.has(prefix)) return { prefix, origin: "shipped" };
    if (!usable.includes(prefix)) return { prefix, origin: "user", cleanup: "unusable" };
    const others = [...wider, ...usable.filter((other) => other !== prefix)];
    if (!isShellCommandAllowed(prefix, others)) return { prefix, origin: "user" };
    const coveredBy = others.find((other) => isShellCommandAllowed(prefix, [other]));
    return { prefix, origin: "user", cleanup: "covered", ...(coveredBy ? { coveredBy } : {}) };
  });
}
