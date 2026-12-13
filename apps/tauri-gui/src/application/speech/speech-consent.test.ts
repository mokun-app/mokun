import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpeechApi, SpeechResult } from "./speech-api.js";
import type { SpeechStatus } from "../../domain/speech.js";
import {
  acceptSpeechTerms,
  declineSpeechTerms,
  ensureTermsAccepted,
  getSpeechConsentRequest,
  resetSpeechConsentForTests,
  subscribeSpeechConsent
} from "./speech-consent.js";

function status(accepted: boolean): SpeechResult<SpeechStatus> {
  return {
    ok: true,
    value: {
      canSpeak: true,
      recognitionAvailable: true,
      dictationAvailable: true,
      voices: [],
      terms: { version: 2, accepted, locale: "en", title: "Terms", text: "Body" },
      settings: { voiceId: null, speed: 1 }
    }
  };
}

function apiOf(accepted: boolean, acceptOk = true) {
  const acceptTerms = vi.fn(
    async (): Promise<SpeechResult<null>> =>
      acceptOk ? { ok: true, value: null } : { ok: false, message: "no" }
  );
  const statusCall = vi.fn(async () => status(accepted));
  return {
    acceptTerms,
    status: statusCall,
    api: { status: statusCall, acceptTerms } as unknown as SpeechApi
  };
}

afterEach(() => resetSpeechConsentForTests());

describe("ensureTermsAccepted", () => {
  it("passes without a dialog when the runtime has the acceptance, and remembers it", async () => {
    const { api, status: statusCall } = apiOf(true);
    expect(await ensureTermsAccepted(api)).toBe(true);
    expect(await ensureTermsAccepted(api)).toBe(true);
    expect(statusCall).toHaveBeenCalledTimes(1);
    expect(getSpeechConsentRequest()).toBeNull();
  });

  it("asks once, records the acceptance with the runtime and goes on", async () => {
    const { api, acceptTerms } = apiOf(false);
    const seen = vi.fn();
    subscribeSpeechConsent(seen);
    const waiting = ensureTermsAccepted(api);
    await vi.waitFor(() => expect(getSpeechConsentRequest()?.terms.title).toBe("Terms"));
    expect(await acceptSpeechTerms()).toBe(true);
    expect(await waiting).toBe(true);
    expect(acceptTerms).toHaveBeenCalledWith(2);
    expect(getSpeechConsentRequest()).toBeNull();
    expect(seen).toHaveBeenCalled();
    // Remembered: no second question in this run.
    expect(await ensureTermsAccepted(api)).toBe(true);
  });

  it("answers no when the dialog is closed", async () => {
    const { api, acceptTerms } = apiOf(false);
    const waiting = ensureTermsAccepted(api);
    await vi.waitFor(() => expect(getSpeechConsentRequest()).not.toBeNull());
    declineSpeechTerms();
    expect(await waiting).toBe(false);
    expect(acceptTerms).not.toHaveBeenCalled();
  });

  it("answers no when the runtime refuses to record the acceptance", async () => {
    const { api } = apiOf(false, false);
    const waiting = ensureTermsAccepted(api);
    await vi.waitFor(() => expect(getSpeechConsentRequest()).not.toBeNull());
    expect(await acceptSpeechTerms()).toBe(false);
    expect(await waiting).toBe(false);
  });

  it("answers the first request with a no when a second one comes", async () => {
    const { api } = apiOf(false);
    const first = ensureTermsAccepted(api);
    await vi.waitFor(() => expect(getSpeechConsentRequest()).not.toBeNull());
    const second = ensureTermsAccepted(api);
    expect(await first).toBe(false);
    await vi.waitFor(() => expect(getSpeechConsentRequest()).not.toBeNull());
    declineSpeechTerms();
    expect(await second).toBe(false);
  });

  it("asks again after a forced check even when it was accepted before", async () => {
    const { api, status: statusCall } = apiOf(true);
    await ensureTermsAccepted(api);
    await ensureTermsAccepted(api, { force: true });
    expect(statusCall).toHaveBeenCalledTimes(2);
  });

  it("is a no when the status cannot be read", async () => {
    const api = { status: async () => ({ ok: false, message: "down" }) } as unknown as SpeechApi;
    expect(await ensureTermsAccepted(api)).toBe(false);
  });
});
