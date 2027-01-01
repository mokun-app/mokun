/**
 * Consent to imported hooks, kept per source: a file or plugin that is added
 * or edited waits for the user on its own and leaves the approved ones running.
 * A plugin Mokun installed may carry the consent the user gave at the install
 * (`hooksAllowed`, void as soon as its files change).
 */

import {
  importedHooksHash,
  readImportedHooksConsent,
  recordImportedHooksConsent,
  type ProjectHooksTrustState
} from "../../hooks/project-hooks-trust.js";
import type { ImportedClaudeHooks, ImportedHookPart } from "./hook-layers.js";

export interface JudgedHookPart {
  part: ImportedHookPart;
  hash: string;
  state: Exclude<ProjectHooksTrustState, "inactive">;
}

/** Each imported source with what the user said about exactly its hooks. */
export function judgeImportedHooks(
  configDir: string,
  workspaceRoot: string,
  imported: ImportedClaudeHooks
): JudgedHookPart[] {
  const consent = readImportedHooksConsent(configDir, workspaceRoot);
  return imported.parts.map((part) => {
    const hash = importedHooksHash(part, workspaceRoot);
    const approved = consent?.sources?.[part.id];
    // A record without sources was given to the whole set, which a single source still matches.
    if (part.allowed || approved === hash || consent?.hooksHash === hash) {
      return { part, hash, state: "trusted" };
    }
    const known =
      consent !== undefined && (consent.sources === undefined || approved !== undefined);
    return { part, hash, state: known ? "changed" : "untrusted" };
  });
}

/** The user approved this source as they were shown it; the others keep their answer. */
export function approveImportedHooks(
  configDir: string,
  workspaceRoot: string,
  { part, hash }: JudgedHookPart
): void {
  const consent = readImportedHooksConsent(configDir, workspaceRoot);
  recordImportedHooksConsent(configDir, workspaceRoot, {
    hooksHash: consent?.hooksHash ?? hash,
    sources: { ...consent?.sources, [part.id]: hash }
  });
}
