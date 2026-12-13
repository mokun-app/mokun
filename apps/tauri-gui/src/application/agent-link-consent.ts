/**
 * Which agents the user already let an outside link start. A link without text
 * asks once per agent definition; a yes is remembered here, on this machine,
 * so the next one runs at once. The consent is keyed on the resolved scope
 * (chat project id, or the Code workspace root), the agent's handle, where its
 * definition comes from (`source`) and the digest of what the file asks for, so
 * the same handle in another project or from another source (an import shadowing
 * a project file), or the same file after its grants, script or triggers
 * changed, asks again. A
 * link that carries text always asks. Kept in the app's client-local storage
 * (`application/storage.ts`).
 */

import { readJson, writeJson, type StorageLike } from "./storage.js";

export const AGENT_LINK_CONSENT_KEY = "mokun.agentLinks.allowed";

/** What a consent key is built from. */
export interface LinkConsentAgent {
  name: string;
  source: string;
  /** The runtime's digest of the powers the file asks for. */
  trustDigest?: string | undefined;
  grants?: readonly string[] | undefined;
  script?: string | undefined;
  mode?: string | undefined;
  triggers?: readonly unknown[] | undefined;
}

/** The scope a consent belongs to: app-wide agents everywhere, others by project or workspace. */
export function linkScope(
  agent: Pick<LinkConsentAgent, "source">,
  projectId: string | null,
  workspaceRoot: string
): string {
  if (agent.source === "user") return "user";
  return projectId ? `project:${projectId}` : `workspace:${workspaceRoot}`;
}

/** FNV-1a 32 bit, hex: a short stand-in digest when the runtime sent none. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** The runtime's `trustDigest`, else a digest of the same powers computed here. */
export function definitionDigest(agent: LinkConsentAgent): string {
  if (agent.trustDigest) return agent.trustDigest;
  return fingerprint(
    JSON.stringify([agent.grants ?? [], agent.mode ?? "", agent.script ?? "", agent.triggers ?? []])
  );
}

function prefix(scope: string, name: string): string {
  return `${scope}\n${name.toLowerCase()}\n`;
}

export function consentKey(agent: LinkConsentAgent, scope: string): string {
  return `${prefix(scope, agent.name)}${agent.source}\n${definitionDigest(agent)}`;
}

function remembered(storage: StorageLike | null): string[] {
  const list = readJson<unknown>(storage, AGENT_LINK_CONSENT_KEY);
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
}

export function isLinkAllowed(storage: StorageLike | null, key: string): boolean {
  return remembered(storage).includes(key);
}

export function allowLink(storage: StorageLike | null, key: string): void {
  const list = remembered(storage);
  if (!list.includes(key)) writeJson(storage, AGENT_LINK_CONSENT_KEY, [...list, key]);
}

/** Whether any definition of this agent is remembered (the editor offers "Revoke"). */
export function hasLinkConsent(storage: StorageLike | null, scope: string, name: string): boolean {
  const head = prefix(scope, name);
  return remembered(storage).some((key) => key.startsWith(head));
}

/** Forgets every remembered definition of one agent (Revoke in the editor, the agent was deleted). */
export function revokeLinks(storage: StorageLike | null, scope: string, name: string): void {
  const head = prefix(scope, name);
  const list = remembered(storage);
  const kept = list.filter((key) => !key.startsWith(head));
  if (kept.length !== list.length) writeJson(storage, AGENT_LINK_CONSENT_KEY, kept);
}
