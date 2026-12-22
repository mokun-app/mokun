/**
 * Whether a text kept beyond this chat repeats untrusted content of the run in
 * its wording: the lexical half of the test a persistent sink is asked on, for
 * a caller that records the answer with what it stores.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { assessWriteHighRiskText } from "./high-risk-action-guard.js";
import type { UntrustedContentLedger } from "./untrusted-content-ledger.js";

export function persistedTextReusesUntrusted(input: {
  text: string;
  trustedMessages: ProviderMessage[];
  ledger: UntrustedContentLedger;
}): boolean {
  return (
    assessWriteHighRiskText({ ...input, path: "", standingInstruction: true }).reusesUntrusted ===
    true
  );
}

/** The test of one run, for the ambient tool-call context (`runWithOutsideContentCheck`). */
export function outsideContentCheckOf(run: {
  history: { getHistory(): ProviderMessage[] };
  untrustedContentLedger: UntrustedContentLedger;
}): (text: string) => boolean {
  return (text) =>
    persistedTextReusesUntrusted({
      text,
      trustedMessages: run.history.getHistory(),
      ledger: run.untrustedContentLedger
    });
}
