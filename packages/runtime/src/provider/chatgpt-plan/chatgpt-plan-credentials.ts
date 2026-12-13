/**
 * The ChatGPT plan sign-in on disk: the installation's agent-host id and the
 * one registration (issued client id, verified identity, tokens). Sealed under
 * a data key in the OS secure store like the other bulk secrets
 * (`utils/sealed-json.ts`); without a store the 0600 file is the fallback —
 * losing a freshly rotated refresh token is worse than the at-rest exposure.
 */

import { readFile, unlink } from "node:fs/promises";
import path from "node:path";

import type { OsSecretStore } from "../../utils/os-secret-store.js";
import {
  ensureSealKey,
  isSealedBlob,
  readSealKey,
  sealJson,
  unsealJson,
  writeOwnerOnlyFileAtomic,
  type SealedBlob
} from "../../utils/sealed-json.js";
import {
  noteSuppressedError,
  unknownErrorCode,
  unknownErrorMessage
} from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { ChatgptPlanTokens } from "./chatgpt-plan-protocol.js";

export const CHATGPT_PLAN_KEY_ACCOUNT = "chatgpt-plan-data-key";

export interface ChatgptPlanRegistration {
  /** The issued client id (`oaiapp_…`), never `dynamic_agent_client`. */
  clientId: string;
  /** Verified ID-token subject: the account identity. */
  subject: string;
  email?: string;
  /** Kept to name the account (`id_token_hint`) when signing in again. */
  idToken?: string;
  /** Absent once a refresh failed for good: the registration waits for a new sign-in. */
  tokens?: ChatgptPlanTokens;
  savedAt: number;
}

export interface ChatgptPlanCredentials {
  /** Opaque, stable id of this installation; chosen once before the first sign-in. */
  agentHostId: string;
  registration?: ChatgptPlanRegistration;
}

interface SealedFile {
  version: 1;
  sealed: SealedBlob;
}

export function chatgptPlanCredentialsPath(configDir: string): string {
  return path.join(configDir, "chatgpt-plan.json");
}

function parseTokens(value: unknown): ChatgptPlanTokens | undefined {
  if (!isRecord(value)) return undefined;
  const { accessToken, refreshToken, idToken, expiresAt, scopes } = value;
  if (typeof accessToken !== "string" || typeof refreshToken !== "string") return undefined;
  if (typeof expiresAt !== "number" || !Array.isArray(scopes)) return undefined;
  return {
    accessToken,
    refreshToken,
    ...(typeof idToken === "string" ? { idToken } : {}),
    expiresAt,
    scopes: scopes.filter((scope): scope is string => typeof scope === "string")
  };
}

function parseRegistration(value: unknown): ChatgptPlanRegistration | undefined {
  if (!isRecord(value)) return undefined;
  const { clientId, subject, email, idToken, tokens, savedAt } = value;
  if (typeof clientId !== "string" || !clientId || typeof subject !== "string" || !subject) {
    return undefined;
  }
  const parsedTokens = parseTokens(tokens);
  return {
    clientId,
    subject,
    ...(typeof email === "string" ? { email } : {}),
    ...(typeof idToken === "string" ? { idToken } : {}),
    ...(parsedTokens ? { tokens: parsedTokens } : {}),
    savedAt: typeof savedAt === "number" ? savedAt : 0
  };
}

export function parseCredentials(value: unknown): ChatgptPlanCredentials | undefined {
  if (!isRecord(value) || typeof value.agentHostId !== "string" || !value.agentHostId) {
    return undefined;
  }
  const registration = parseRegistration(value.registration);
  return { agentHostId: value.agentHostId, ...(registration ? { registration } : {}) };
}

function isSealedFile(value: unknown): value is SealedFile {
  return isRecord(value) && value.version === 1 && isSealedBlob(value.sealed);
}

export class ChatgptPlanCredentialStore {
  constructor(
    private readonly filePath: string,
    private readonly secretStore: OsSecretStore | null | undefined
  ) {}

  async read(): Promise<ChatgptPlanCredentials | undefined> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(this.filePath, "utf8"));
    } catch (error) {
      if (unknownErrorCode(error) !== "ENOENT") {
        noteSuppressedError("chatgpt-plan-credentials.read", error, "probe");
      }
      return undefined;
    }
    if (!isSealedFile(parsed)) return parseCredentials(parsed);
    if (!this.secretStore) return undefined;
    try {
      const key = await readSealKey(this.secretStore, CHATGPT_PLAN_KEY_ACCOUNT);
      if (!key) throw new Error("data key missing from the secure store");
      return parseCredentials(unsealJson(parsed.sealed, key));
    } catch (error) {
      console.warn(
        `[chatgpt-plan] cannot open the stored sign-in (${unknownErrorMessage(error)}); sign in again`
      );
      return undefined;
    }
  }

  async write(credentials: ChatgptPlanCredentials): Promise<void> {
    if (this.secretStore) {
      try {
        const key = await ensureSealKey(this.secretStore, CHATGPT_PLAN_KEY_ACCOUNT);
        const doc: SealedFile = {
          version: 1,
          sealed: sealJson(credentials, key, CHATGPT_PLAN_KEY_ACCOUNT)
        };
        await writeOwnerOnlyFileAtomic(this.filePath, JSON.stringify(doc, null, 2));
        return;
      } catch (error) {
        console.warn(
          `[chatgpt-plan] secure store unavailable (${unknownErrorMessage(error)}); keeping the sign-in as an owner-only file`
        );
      }
    }
    await writeOwnerOnlyFileAtomic(this.filePath, JSON.stringify(credentials, null, 2));
  }

  async remove(): Promise<void> {
    try {
      await unlink(this.filePath);
    } catch (error) {
      if (unknownErrorCode(error) !== "ENOENT") throw error;
    }
  }
}
