/**
 * What a sub-agent's write is to the parent, by where it lands:
 *
 *  - `consent`: a file that grants or runs something (permissions, settings,
 *    hooks and their scripts, agent definitions, connectors). Never merged, so
 *    no sub-agent grants itself or its parent anything; a changed one is
 *    reported. Which project files these are is the write plane's knowledge
 *    (`PROJECT_CONSENT_ENTRIES` through its verdicts), not a list kept here.
 *  - `state`: what else sits in `.mokun/` (scratch, caches, run records). Ignored.
 *  - `ordinary`: everything else, including what the user keeps in `.mokun/`.
 */

import path from "node:path";

import { workspaceHookScriptPaths } from "../../hooks/hook-script-refs.js";
import { projectConsentFileReason } from "../../tools/workspace-write/path-identity.js";
import { consentBearingTarget } from "../policy/path-boundary-policy.js";

/** Mokun's own connector config, which the project consent entries do not name. */
const MOKUN_CONNECTOR_ENTRIES: ReadonlySet<string> = new Set(["mcp.json", "mcp.d"]);

/**
 * Entries of `.mokun/` that hold what the user keeps: copied into a worktree at
 * spawn and merged back.
 */
export const MOKUN_CONTENT_ENTRIES: readonly string[] = [
  "AGENTS.md",
  "commands",
  "conventions.md",
  "downloads",
  "mockups",
  "regressions.json",
  "research",
  "skills",
  "skills-chat",
  "skills-code",
  "specs",
  "web-collections",
  "workflows"
];
const CONTENT_NAMES: ReadonlySet<string> = new Set(
  MOKUN_CONTENT_ENTRIES.map((entry) => entry.toLowerCase())
);

export type WorktreeEntryScope = "consent" | "state" | "ordinary";

/** The scope of repo-relative paths under `repoRoot`; the hook files are read once. */
export function worktreeEntryScopes(repoRoot: string): (relative: string) => WorktreeEntryScope {
  const hookScripts = workspaceHookScriptPaths(repoRoot);
  return (relative) => {
    const [head = "", entry = ""] = relative.toLowerCase().split("/");
    if (head === ".mokun" && MOKUN_CONNECTOR_ENTRIES.has(entry)) return "consent";
    const consent =
      consentBearingTarget(relative, repoRoot, hookScripts) !== undefined ||
      projectConsentFileReason(path.join(repoRoot, relative), [repoRoot]) !== null;
    if (consent) return "consent";
    return head === ".mokun" && !CONTENT_NAMES.has(entry) ? "state" : "ordinary";
  };
}
