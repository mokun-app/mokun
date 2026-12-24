/**
 * The ChatGPT plan sign-in on disk: the installation's agent-host id and the
 * one registration (issued client id, verified identity, tokens), sealed
 * (`utils/sealed-record-file.ts`).
 */

import path from "node:path";

import type { OsSecretStore } from "../../utils/os-secret-store.js";
import { SealedRecordFile } from "../../utils/sealed-record-file.js";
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

export class ChatgptPlanCredentialStore extends SealedRecordFile<ChatgptPlanCredentials> {
  constructor(file: string, secretStore: OsSecretStore | null | undefined) {
    super({
      file,
      label: "chatgpt-plan",
      keyAccount: CHATGPT_PLAN_KEY_ACCOUNT,
      secretStore: () => secretStore,
      parse: parseCredentials
    });
  }
}
