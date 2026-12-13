/**
 * The one-time consent to the voice models' terms that read-aloud and talk mode share. The
 * flow asks `ensureTermsAccepted`; when the stored acceptance does not cover the runtime's
 * current terms it parks a request here and waits. The UI shows the dialog from
 * `getSpeechConsentRequest()` (title and text come from the runtime in the user's language),
 * and answers with `acceptSpeechTerms()` ("Understood") or `declineSpeechTerms()` (closed).
 * Swift twin: `VoiceService+ReadAloud.ensureTermsAccepted / resolveConsent`.
 */

import type { SpeechTerms } from "../../domain/speech.js";
import type { SpeechApi } from "./speech-api.js";

export interface SpeechConsentRequest {
  terms: SpeechTerms;
}

interface Pending {
  request: SpeechConsentRequest;
  api: SpeechApi;
  settle: (accepted: boolean) => void;
}

let pending: Pending | null = null;
/** The terms version this run already knows the runtime accepted (saves a round trip per start). */
let acceptedVersion = 0;
let resolving = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function getSpeechConsentRequest(): SpeechConsentRequest | null {
  return pending?.request ?? null;
}

export function subscribeSpeechConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * True once the terms are accepted; asks the user the first time. `force` ignores what this run
 * remembers: the runtime refused with `terms_required`, so its terms moved on.
 */
export async function ensureTermsAccepted(
  api: SpeechApi,
  options: { force?: boolean } = {}
): Promise<boolean> {
  if (options.force) acceptedVersion = 0;
  else if (acceptedVersion > 0) return true;
  const status = await api.status();
  if (!status.ok) return false;
  if (status.value.terms.accepted) {
    acceptedVersion = status.value.terms.version;
    return true;
  }
  // A second request while one is open answers the first with a no.
  pending?.settle(false);
  return new Promise<boolean>((resolve) => {
    const entry: Pending = {
      request: { terms: status.value.terms },
      api,
      settle(accepted) {
        if (pending === entry) pending = null;
        notify();
        resolve(accepted);
      }
    };
    pending = entry;
    notify();
  });
}

/** "Understood": records the acceptance with the runtime, then lets the waiting flow go on. */
export async function acceptSpeechTerms(): Promise<boolean> {
  const entry = pending;
  if (!entry || resolving) return false;
  resolving = true;
  try {
    const done = await entry.api.acceptTerms(entry.request.terms.version);
    if (done.ok) acceptedVersion = entry.request.terms.version;
    entry.settle(done.ok);
    return done.ok;
  } finally {
    resolving = false;
  }
}

/**
 * The dialog closed without accepting. Closing right after "Understood" must not answer the
 * waiting flow while the acceptance is still on its way.
 */
export function declineSpeechTerms(): void {
  if (resolving) return;
  pending?.settle(false);
}

export function resetSpeechConsentForTests(): void {
  pending = null;
  acceptedVersion = 0;
  resolving = false;
  listeners.clear();
}
