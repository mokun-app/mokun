/**
 * The local-key backend: the data key is derived on this machine instead of
 * held by an OS store (HKDF-SHA256 over the machine id, a per-user random salt
 * file in the config dir and the OS user id, `info` = the account name).
 * Weaker than a Keychain / Secret Service, since the key material sits beside
 * the data, but sealed data is useless in a copy taken off the machine or out
 * of a backup (`backup/backup-include.ts` skips the salt).
 *
 * `get` always answers, so `ensureSealKey` never mints and `add` / `set` have
 * nothing to store. The Tauri shell (`credentials.rs`) derives the same key.
 */

import { hkdfSync, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { OsSecretStore } from "./os-secret-core.js";
import { noteSuppressedError } from "./unknown-error.js";

export const LOCAL_SEAL_SALT_FILE = "local-seal-salt";
const SALT_BYTES = 32; // @provenance external HKDF salt: one SHA-256 block of entropy
const KEY_BYTES = 32; // @provenance external AES-256-GCM key size
const MACHINE_ID_FILES = ["/etc/machine-id", "/var/lib/dbus/machine-id"];

export interface LocalKeyInputs {
  /** Machine id; defaults to the Linux machine-id files, empty elsewhere. */
  machineId?: string;
  /** OS user id; defaults to this process's (empty on Windows). */
  uid?: number;
}

function readMachineId(): string {
  for (const file of MACHINE_ID_FILES) {
    try {
      const id = fs.readFileSync(file, "utf8").trim();
      if (id) return id;
    } catch (error) {
      noteSuppressedError("os-secret-local.machine-id", error, "probe");
    }
  }
  return "";
}

/** The per-user salt: created once with `wx`, so two runtimes starting together agree on one. */
function loadSalt(configDir: string): Buffer {
  const file = path.join(configDir, LOCAL_SEAL_SALT_FILE);
  try {
    return fs.readFileSync(file);
  } catch (error) {
    noteSuppressedError("os-secret-local.salt-read", error, "probe");
  }
  fs.mkdirSync(configDir, { recursive: true });
  try {
    fs.writeFileSync(file, randomBytes(SALT_BYTES), { flag: "wx", mode: 0o600 });
  } catch (error) {
    noteSuppressedError("os-secret-local.salt-create", error, "probe");
  }
  return fs.readFileSync(file);
}

export function createLocalKeySecretStore(
  configDir: string,
  inputs: LocalKeyInputs = {}
): OsSecretStore {
  return {
    kind: "local-key",
    get: (account) => {
      const machineId = inputs.machineId ?? readMachineId();
      const uid = inputs.uid ?? process.getuid?.() ?? "";
      const ikm = Buffer.from(`${machineId}\n${uid}`, "utf8");
      const key = hkdfSync("sha256", ikm, loadSalt(configDir), account, KEY_BYTES);
      return Promise.resolve(Buffer.from(key).toString("hex"));
    },
    set: () => Promise.resolve(),
    add: () => Promise.resolve(false)
  };
}
