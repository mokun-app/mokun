/**
 * How a path rule meets a call's paths, and which listed files a deny rule keeps
 * from the model.
 */

import path from "node:path";

import {
  absoluteCallPath,
  absoluteGlob,
  isAncestorOrSame,
  literalGlobDirectory,
  pathGlobMatches,
  realCallPathCandidates,
  rootRespellings,
  withDescendants
} from "../tools/approval/permission-path-match.js";
import { shellRulesFoldCase } from "./shell-rule-match.js";
import type { ParsedPermissionRule, PermissionCallFacts } from "./permission-rules.js";

/**
 * How a path rule meets a call: `direct` when a call path lies inside the glob, `scope`
 * when a call path is a folder (or the workspace) that contains the glob's literal
 * directory, so the call reaches the ruled place without naming it. Allow rules know
 * only `direct`.
 */
export function pathRuleMatch(
  rule: ParsedPermissionRule,
  ruleGlob: string,
  facts: PermissionCallFacts,
  workspaceRoot: string,
  platform: NodeJS.Platform
): "direct" | "scope" | undefined {
  // Paths are resolved (`.`, `..`) before matching; deny / ask fold case where the
  // filesystem does (`Secrets/k` is `secrets/k`), fold Unicode normalization
  // (APFS: NFC and NFD spell one file) and cover a directory's contents, as
  // gitignore patterns do (fail closed).
  const restrictive = rule.decision !== "allow";
  const glob = path.posix.normalize(absoluteGlob(ruleGlob, workspaceRoot, platform));
  const fold = restrictive && shellRulesFoldCase(platform);
  const spell = (text: string): string => {
    const normalized = restrictive ? text.normalize("NFC") : text;
    return fold ? normalized.toLowerCase() : normalized;
  };
  const folded = spell(glob);
  const globs = restrictive ? withDescendants(folded) : [folded];
  const ruledDirectory = restrictive ? literalGlobDirectory(folded) : undefined;
  const globMatches = (candidate: string): boolean =>
    globs.some((g) => pathGlobMatches(g, candidate, restrictive));
  const containsRule = (candidate: string): boolean =>
    ruledDirectory !== undefined && isAncestorOrSame(candidate, ruledDirectory);
  const placeOf = (p: string): "direct" | "scope" | undefined => {
    const abs = absoluteCallPath(p, workspaceRoot, platform);
    const lexical = globMatches(spell(abs));
    if (platform !== process.platform) {
      if (lexical) return "direct";
      return restrictive && containsRule(spell(abs)) ? "scope" : undefined;
    }
    // An allow covers the path as spelled AND where it really lands (a symlink out of the
    // allowed folder is not inside it); a deny / ask also fires when the real place matches,
    // or the path is spelled through the other form of a symlinked root.
    const real = realCallPathCandidates(abs, workspaceRoot);
    if (!restrictive) {
      return lexical && (real.length === 0 || real.some((c) => pathGlobMatches(folded, c, false)))
        ? "direct"
        : undefined;
    }
    const spellings = [...real, ...rootRespellings(abs, workspaceRoot)].map(spell);
    if (lexical || spellings.some(globMatches)) return "direct";
    return [spell(abs), ...spellings].some(containsRule) ? "scope" : undefined;
  };
  const callPaths = facts.paths ?? [];
  // An allow covers a call only when it covers every path of it.
  if (!restrictive) {
    return callPaths.length > 0 && callPaths.every((p) => placeOf(p) === "direct")
      ? "direct"
      : undefined;
  }
  const places = callPaths.map(placeOf);
  return places.includes("direct") ? "direct" : places.includes("scope") ? "scope" : undefined;
}

/**
 * Whether a file a search or listing reported lies under a path one of the
 * `decision` (deny or ask) rules for this tool names; undefined when no such path
 * rule applies. The result is filtered with it after the call ran
 * (`PermissionCallFacts.listsResults`).
 */
export function deniedListingPredicate(
  rules: readonly ParsedPermissionRule[],
  facts: PermissionCallFacts,
  workspaceRoot: string,
  platform: NodeJS.Platform = process.platform,
  decision: "deny" | "ask" = "deny"
): ((listedPath: string) => boolean) | undefined {
  const applicable = rules.flatMap((rule) =>
    rule.decision === decision &&
    rule.pattern?.kind === "path" &&
    rule.tools.includes(facts.toolName)
      ? [{ rule, glob: rule.pattern.glob }]
      : []
  );
  if (applicable.length === 0) return undefined;
  return (listedPath) =>
    applicable.some(
      ({ rule, glob }) =>
        pathRuleMatch(
          rule,
          glob,
          { toolName: facts.toolName, paths: [listedPath] },
          workspaceRoot,
          platform
        ) === "direct"
    );
}
