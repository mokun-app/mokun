import {
  deniedByUser,
  formatPermissionRejection,
  type PermissionResolution
} from "../../permissions/permission-resolution.js";
import { parseWideningRule } from "../../permissions/session-shell-rules.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import type { AssessedCall, prepareAsk } from "./permission-call-assessment.js";
import { refusedNetworkRefusal } from "./permission-network-offer.js";

/** The rejection the model reads after the dialog ended without a yes. */
export function declinedRejection(
  code: Extract<PermissionResolution, { allowed: false }>["code"],
  preflight: ReturnType<typeof prepareAsk>["preflight"],
  boundary: AssessedCall["boundary"],
  owedAsk: AssessedCall["owedAsk"]
): string {
  // A no of the user is led by its own marker whatever the ask was about: the clients show a
  // decision by it, not a call that failed.
  const said = (text: string) => (code === "user_denied" ? deniedByUser(text) : text);
  // A declining dialog must not tell the model less than the channel-less path would: the boundary
  // verdict names the rejection, and a preflight code (e.g. workspace_file_access) outranks it.
  if (preflight.kind === "ask" && preflight.denyCode) {
    return said(formatPermissionRejection(preflight.denyCode));
  }
  if (boundary?.decision === "ask" && boundary.declined) {
    return said(renderBlockedRefusal(boundary.declined));
  }
  if (owedAsk?.declinedMessage && code === "user_denied") {
    return owedAsk.declinedMessage;
  }
  const widening =
    preflight.kind === "ask"
      ? parseWideningRule(preflight.prompt.rememberRule?.rule ?? "")
      : undefined;
  if (widening?.hosts.length && code === "user_denied") {
    return said(renderBlockedRefusal(refusedNetworkRefusal(widening.hosts)));
  }
  return formatPermissionRejection(code);
}
