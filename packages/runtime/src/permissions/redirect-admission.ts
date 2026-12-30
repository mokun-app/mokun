/**
 * Judges a redirect hop of a fetch against the same rules that admitted the
 * call. A domain rule is evaluated on the URL a call names; a redirect would
 * otherwise carry the fetch to any host the first one points at, so an allow
 * rule on `docs.example` would widen to the open redirector's target and a
 * deny rule on the target would never fire.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";

/** The lower-case host of a URL; undefined for text that is none. */
export function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch (error) {
    noteSuppressedError("redirect-admission.hostOf", error, "probe");
    return undefined;
  }
}

/** The slice of a policy verdict a hop is compared by. */
export interface HopVerdict {
  decision: "allow" | "ask" | "deny";
  matchedRuleId?: string | undefined;
  reason?: string | undefined;
}

/**
 * The refusal text when `hop` leaves what `original` admitted, undefined when
 * the hop is judged the same way:
 * - a deny always refuses;
 * - an allow passes unless the original needed a rule and the hop matches none;
 * - an ask passes only on a host the call already named (the user answered for it).
 */
export function hopRefusal(input: {
  original: HopVerdict;
  hop: HopVerdict;
  hopUrl: string;
  callUrls: readonly string[];
}): string | undefined {
  const { original, hop, hopUrl, callUrls } = input;
  if (hop.decision === "deny")
    return `it is denied by the permission rules (${hop.reason ?? "deny"}).`;
  if (hop.decision === "allow") {
    return original.matchedRuleId !== undefined && hop.matchedRuleId === undefined
      ? "it leaves the domains the allow rule covers."
      : undefined;
  }
  const host = hostOf(hopUrl);
  return host !== undefined && callUrls.some((url) => hostOf(url) === host)
    ? undefined
    : "it leaves the domains this call was approved for.";
}
