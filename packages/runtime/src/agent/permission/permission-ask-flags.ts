/**
 * What a client may do with a parked permission ask, decided once here so no
 * client reads `safetyLevel` or `safetyWarning` to build its buttons.
 */

import type { PermissionAskFlags } from "../../contracts/permission-presentation.js";

export function permissionAskFlags(ask: {
  safetyLevel?: string | undefined;
  safetyWarning?: string | undefined;
}): PermissionAskFlags {
  // A secret write is refused outright: no answer runs it.
  const refused = ask.safetyLevel === "secret_write";
  return { canAllow: !refused, refused, flagged: Boolean(ask.safetyWarning) };
}
