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
  type ProjectHooksTrustState,
  type ProjectHooksTrustStatus
} from "../../hooks/project-hooks-trust.js";
import {
  mergeHookConfigs,
  type ImportedClaudeHooks,
  type ImportedHookPart
} from "./hook-layers.js";
import type { MokunProjectHooksConfig } from "../../hooks/hook-config-types.js";

export interface JudgedHookPart {
  part: ImportedHookPart;
  hash: string;
  state: Exclude<ProjectHooksTrustState, "inactive">;
}

export interface ImportedHooksVerdict {
  /** Over every source: `trusted` only when all are. */
  trust: ProjectHooksTrustStatus;
  parts: JudgedHookPart[];
  /** The hooks that may run. */
  runnable: MokunProjectHooksConfig;
}

export function judgeImportedHooks(
  configDir: string,
  workspaceRoot: string,
  imported: ImportedClaudeHooks
): ImportedHooksVerdict {
  const consent = readImportedHooksConsent(configDir, workspaceRoot);
  const parts = imported.parts.map((part): JudgedHookPart => {
    const hash = importedHooksHash([part], workspaceRoot);
    const approved = consent?.sources?.[part.id];
    // A record without sources was given to the whole set, which a single source still matches.
    if (part.allowed || approved === hash || consent?.hooksHash === hash) {
      return { part, hash, state: "trusted" };
    }
    const known =
      consent !== undefined && (consent.sources === undefined || approved !== undefined);
    return { part, hash, state: known ? "changed" : "untrusted" };
  });
  const runnable = mergeHookConfigs(
    parts.filter(({ state }) => state === "trusted").map(({ part }) => part.config)
  );
  if (parts.length === 0) return { trust: { state: "inactive" }, parts, runnable };
  const off = parts.filter(({ state }) => state !== "trusted");
  const state = off.length === 0 ? "trusted" : consent ? "changed" : "untrusted";
  return {
    trust: { state, hooksHash: importedHooksHash(imported.parts, workspaceRoot) },
    parts,
    runnable
  };
}

/** The user approved every source they were shown. */
export function approveImportedHooks(
  configDir: string,
  workspaceRoot: string,
  verdict: ImportedHooksVerdict
): void {
  recordImportedHooksConsent(configDir, workspaceRoot, {
    hooksHash: verdict.trust.hooksHash ?? "",
    sources: Object.fromEntries(verdict.parts.map(({ part, hash }) => [part.id, hash]))
  });
}
