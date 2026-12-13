/**
 * Session-scoped thrash bump for greenfield scaffold strictness.
 *
 * Lives on the orchestrator for the session lifetime; each submit snapshots
 * `bumpActive` into `LoopTurnContext` at bootstrap. Clears on successful
 * toolchain install or bootstrap marker — same class as D16 pin ledger.
 *
 * Every signal is evidence of NON-PROGRESS on one subject (the same failing
 * install, the same manifest rewritten again, an `npm view` pin loop). Ignoring
 * a steer is not one: the scaffold guard is fail-open, so writing your own
 * `package.json` and then editing it is a legal hand-scaffold, not thrash. A
 * "scaffold_steer_ignore" signal once counted exactly that and forced
 * `tool_choice` on the next submit.
 */

import { normalizeWorkspaceRelPath } from "../tools/workspace-scan-utils.js";
import { segmentCommandWord } from "../tools/shell-command-segments.js";

export type ThrashSignalKind =
  | "npm_view_shell"
  | "failed_install"
  | "manifest_rewrite"
  | "aborted_node_init";

export interface ThrashStrictnessSnapshot {
  bumpActive: boolean;
  triggers: readonly ThrashSignalKind[];
}

const NPM_VIEW_SHELL_RE = /\bnpm\s+view\b/i;

export function shellCommandLooksLikeNpmViewLoop(command: string): boolean {
  for (const segment of command.split(/&&|\|\||;/)) {
    const word = segmentCommandWord(segment);
    if (word === "npm" && NPM_VIEW_SHELL_RE.test(segment)) return true;
  }
  return NPM_VIEW_SHELL_RE.test(command);
}

export class ThrashStrictnessAccumulator {
  private bumpActive = false;
  private readonly triggers = new Set<ThrashSignalKind>();
  private npmViewCount = 0;
  private readonly manifestRewrites = new Map<string, number>();
  private readonly failedInstallKeys = new Map<string, number>();

  snapshot(): ThrashStrictnessSnapshot {
    return { bumpActive: this.bumpActive, triggers: [...this.triggers] };
  }

  reset(): void {
    this.bumpActive = false;
    this.triggers.clear();
    this.npmViewCount = 0;
    this.manifestRewrites.clear();
    this.failedInstallKeys.clear();
  }

  /** Successful install or bootstrap marker — thrash class cleared for the session. */
  noteScaffoldProgress(): void {
    this.reset();
  }

  noteAbortedNodeInitOnDisk(): void {
    this.activate("aborted_node_init");
  }

  recordNpmViewShell(): void {
    this.npmViewCount += 1;
    if (this.npmViewCount >= 2) this.activate("npm_view_shell");
  }

  recordFailedInstall(manifestKey: string): void {
    const key = manifestKey.trim() || "unknown";
    const count = (this.failedInstallKeys.get(key) ?? 0) + 1;
    this.failedInstallKeys.set(key, count);
    if (count >= 2) this.activate("failed_install");
  }

  recordManifestRewrite(relPath: string): void {
    const key = normalizeWorkspaceRelPath(relPath);
    if (!key) return;
    const count = (this.manifestRewrites.get(key) ?? 0) + 1;
    this.manifestRewrites.set(key, count);
    if (count >= 3) this.activate("manifest_rewrite");
  }

  private activate(kind: ThrashSignalKind): void {
    this.bumpActive = true;
    this.triggers.add(kind);
  }
}
