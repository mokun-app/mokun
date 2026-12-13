/**
 * The pairing of Mokun with a browser profile: the extension's token that the
 * user chose to hand over ("connect without asking from now on"), one per
 * profile. It is sealed on disk like the cookie jar (`utils/sealed-json.ts`,
 * data key in the OS secure store, owner-only file); without a secure store it
 * lives in memory for this run and is asked again next time. A token the
 * extension no longer knows is harmless — its page asks — and is replaced when
 * the user pairs again.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { OsSecretStore } from "../../../utils/os-secret-store.js";
import {
  ensureSealKey,
  isSealedBlob,
  readSealKey,
  sealJson,
  unsealJson,
  writeOwnerOnlyFileAtomic
} from "../../../utils/sealed-json.js";
import { noteSuppressedError, unknownErrorCode } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { BROWSER_PANE_COOKIE_DIR } from "../browser-pane-cookie-jar.js";

export const PAIRING_KEY_ACCOUNT = "chrome-extension-pairing-key";
const FILE_VERSION = 1;

export function chromePairingPath(configDir: string): string {
  return path.join(configDir, BROWSER_PANE_COOKIE_DIR, "chrome-extension-pairing.json");
}

export class ChromePairingStore {
  private tokens: Record<string, string> | undefined;
  /** Writes run one after another, so two profiles paired together keep both tokens. */
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly store: OsSecretStore | null
  ) {}

  async get(profileId: string): Promise<string | undefined> {
    return (await this.load())[profileId];
  }

  set(profileId: string, token: string): Promise<void> {
    const run = this.chain.then(async () => {
      const tokens = { ...(await this.load()), [profileId]: token };
      this.tokens = tokens;
      await this.save(tokens);
    });
    this.chain = run.catch((error: unknown) =>
      noteSuppressedError("chrome-extension.pairing-write", error, "best-effort")
    );
    return run;
  }

  private async save(tokens: Record<string, string>): Promise<void> {
    if (!this.store) return;
    const key = await ensureSealKey(this.store, PAIRING_KEY_ACCOUNT);
    const doc = { version: FILE_VERSION, sealed: sealJson({ tokens }, key, PAIRING_KEY_ACCOUNT) };
    await writeOwnerOnlyFileAtomic(this.filePath, JSON.stringify(doc));
  }

  private async load(): Promise<Record<string, string>> {
    this.tokens ??= await this.read();
    return this.tokens;
  }

  private async read(): Promise<Record<string, string>> {
    if (!this.store) return {};
    try {
      const doc: unknown = JSON.parse(await readFile(this.filePath, "utf-8"));
      const key = await readSealKey(this.store, PAIRING_KEY_ACCOUNT);
      if (!key || !isRecord(doc) || !isSealedBlob(doc.sealed)) return {};
      const sealed = unsealJson(doc.sealed, key);
      const tokens = isRecord(sealed) && isRecord(sealed.tokens) ? sealed.tokens : {};
      return Object.fromEntries(
        Object.entries(tokens).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""
        )
      );
    } catch (error) {
      if (unknownErrorCode(error) !== "ENOENT") {
        noteSuppressedError("chrome-extension.pairing-read", error, "probe");
      }
      return {};
    }
  }
}
