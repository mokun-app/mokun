import { describe, expect, it } from "vitest";

import { readSecretStoreStatus, secretStoreNeedsAnswer } from "./secret-store.js";

describe("secret store status", () => {
  it("reads the runtime's answer and rejects a malformed one", () => {
    expect(
      readSecretStoreStatus({ store: "secret-service", localKeyConsent: true, envConsent: false })
    ).toEqual({ store: "secret-service", localKeyConsent: true, envConsent: false });
    expect(
      readSecretStoreStatus({ store: "vault", localKeyConsent: null, envConsent: false })
    ).toBeNull();
    expect(
      readSecretStoreStatus({ store: null, localKeyConsent: "yes", envConsent: false })
    ).toBeNull();
    expect(readSecretStoreStatus(null)).toBeNull();
  });

  it("asks only when nothing stores, nobody answered and no operator decided", () => {
    expect(secretStoreNeedsAnswer({ store: null, localKeyConsent: null, envConsent: false })).toBe(
      true
    );
    expect(secretStoreNeedsAnswer({ store: null, localKeyConsent: false, envConsent: false })).toBe(
      false
    );
    expect(secretStoreNeedsAnswer({ store: null, localKeyConsent: null, envConsent: true })).toBe(
      false
    );
    expect(
      secretStoreNeedsAnswer({ store: "windows-dpapi", localKeyConsent: null, envConsent: false })
    ).toBe(false);
  });
});
