import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  envConsentsToLocalKeySecrets,
  localKeySecretsAllowed,
  readLocalKeySecretConsent,
  SECRET_STORE_CONSENT_FILE,
  writeLocalKeySecretConsent
} from "./secret-store-consent.js";

describe("secret store consent", () => {
  it("is undecided until the user answers", () => {
    const dir = makeTempDirSync("mokun-consent-");
    expect(readLocalKeySecretConsent(dir)).toBeUndefined();
    expect(localKeySecretsAllowed(dir, {})).toBe(false);
  });

  it("records a yes and a no, owner-only", () => {
    const dir = makeTempDirSync("mokun-consent-");
    writeLocalKeySecretConsent(dir, true);
    expect(readLocalKeySecretConsent(dir)).toBe(true);
    expect(localKeySecretsAllowed(dir, {})).toBe(true);
    if (process.platform !== "win32") {
      const mode = fs.statSync(path.join(dir, SECRET_STORE_CONSENT_FILE)).mode & 0o777;
      expect(mode).toBe(0o600);
    }
    writeLocalKeySecretConsent(dir, false);
    expect(readLocalKeySecretConsent(dir)).toBe(false);
    expect(localKeySecretsAllowed(dir, {})).toBe(false);
  });

  it("lets MOKUN_SECRET_STORE=file consent for headless runs", () => {
    const dir = makeTempDirSync("mokun-consent-");
    expect(envConsentsToLocalKeySecrets({ MOKUN_SECRET_STORE: " File " })).toBe(true);
    expect(envConsentsToLocalKeySecrets({ MOKUN_SECRET_STORE: "keychain" })).toBe(false);
    writeLocalKeySecretConsent(dir, false);
    expect(localKeySecretsAllowed(dir, { MOKUN_SECRET_STORE: "file" })).toBe(true);
  });

  it("treats an unreadable record as undecided", () => {
    const dir = makeTempDirSync("mokun-consent-");
    fs.writeFileSync(path.join(dir, SECRET_STORE_CONSENT_FILE), "{not json");
    expect(readLocalKeySecretConsent(dir)).toBeUndefined();
    fs.writeFileSync(
      path.join(dir, SECRET_STORE_CONSENT_FILE),
      JSON.stringify({ localKey: "yes" })
    );
    expect(readLocalKeySecretConsent(dir)).toBeUndefined();
  });
});
