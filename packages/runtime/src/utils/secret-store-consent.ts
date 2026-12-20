/**
 * Where secrets go when this machine has no OS secure store
 * (`os-secret-store.ts` resolved `null`, e.g. Linux without a Secret Service).
 * Without the user's consent they stay in memory for this process only; with
 * it they are sealed under a key derived on this machine (the local-key store)
 * — weaker than an OS store, since the key material sits beside the data, but
 * never plaintext and useless in a copy taken off the machine. The user
 * decides once, in a client; headless runs decide with `MOKUN_SECRET_STORE=file`.
 *
 * The record lives in Mokun's global config dir, never in a workspace, and is
 * a decision record (`backup/backup-include.ts`): a backup neither carries it
 * out nor restores it in.
 */

import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "./atomic-write.js";
import { noteSuppressedError } from "./unknown-error.js";
import { isRecord } from "./unknown-record.js";

export const SECRET_STORE_CONSENT_FILE = "secret-store-local-key-consent.json";

/** `MOKUN_SECRET_STORE=file`: the operator's standing consent for this process. */
export function envConsentsToLocalKeySecrets(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.MOKUN_SECRET_STORE ?? "").trim().toLowerCase() === "file";
}

/** The user's recorded answer: `true` / `false`, or `undefined` while nobody asked yet. */
export function readLocalKeySecretConsent(configDir: string): boolean | undefined {
  let text: string;
  try {
    text = fs.readFileSync(path.join(configDir, SECRET_STORE_CONSENT_FILE), "utf8");
  } catch (error) {
    noteSuppressedError("secret-store-consent.read", error, "probe");
    return undefined;
  }
  try {
    const record: unknown = JSON.parse(text);
    return isRecord(record) && typeof record.localKey === "boolean" ? record.localKey : undefined;
  } catch (error) {
    noteSuppressedError("secret-store-consent.parse", error, "probe");
    return undefined;
  }
}

export function writeLocalKeySecretConsent(configDir: string, localKey: boolean): void {
  fs.mkdirSync(configDir, { recursive: true });
  writeFileAtomic(
    path.join(configDir, SECRET_STORE_CONSENT_FILE),
    `${JSON.stringify({ localKey, decidedAt: new Date().toISOString() }, null, 2)}\n`,
    { mode: 0o600 }
  );
}

/** May secrets be sealed under the local-key store when no OS store exists? */
export function localKeySecretsAllowed(
  configDir: string,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return envConsentsToLocalKeySecrets(env) || readLocalKeySecretConsent(configDir) === true;
}
