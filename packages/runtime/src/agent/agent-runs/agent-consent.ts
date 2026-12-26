// ── Agent consent ───────────────────────────────────────────────────────────
// What consent to one definition of the catalog covers, and its trust state.
import {
  type TrustHost,
  type AgentProject,
  homeSkills,
  sharedAgentProject
} from "./agent-catalog.js";
import {
  type AgentTrustSubject,
  type AgentTrustStatus,
  resolveAgentTrust,
  computeAgentTrustDigest,
  recordAgentTrust
} from "./agent-trust.js";
import { skillContentHash, scriptFilesHash } from "./agent-trust-content.js";

/**
 * The definition as consent sees it: the file's own fields plus the content of
 * what it names but does not contain — each skill's instructions and the script
 * file a `script` command runs. Every trust question (state, digest, recording)
 * goes through here, so the content hashes are computed in one place.
 */
export function agentTrustSubject(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject
): AgentTrustSubject {
  const catalog = entry.skills?.length ? homeSkills(ctx, project, entry) : undefined;
  const skills = catalog
    ? Object.fromEntries(
        (entry.skills ?? []).map((id) => [id, skillContentHash(catalog.getById(id)?.content)])
      )
    : undefined;
  // The script runs where the run lives (`runProjectOf`): app-wide agents in the chat space.
  const runRoot =
    entry.source === "user" && ctx.isChatMode ? sharedAgentProject(ctx).root : project.root;
  const script =
    entry.mode === "script" && entry.script ? scriptFilesHash(entry.script, runRoot) : undefined;
  return skills || script
    ? { ...entry, content: { ...(skills ? { skills } : {}), ...(script ? { script } : {}) } }
    : entry;
}

/**
 * Consent state of a project or imported definition found in `project`; undefined
 * when it holds no powers that need consent. Until `trusted` its triggers do
 * not fire, its grants are not applied and its script does not run.
 */
export function agentTrustOf(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject
): AgentTrustStatus | undefined {
  return resolveAgentTrust(ctx.configDir, project.root, agentTrustSubject(ctx, project, entry));
}

/** The digest `trustAgentDefinition` must echo for `entry`. */
export function agentTrustDigestOf(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject
): string {
  return computeAgentTrustDigest(agentTrustSubject(ctx, project, entry));
}

/** Record the user's consent to `entry` (pinned to `expectedDigest` when given). */
export function recordAgentConsent(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject,
  expectedDigest?: string
): AgentTrustStatus | undefined {
  return recordAgentTrust(
    ctx.configDir,
    project.root,
    agentTrustSubject(ctx, project, entry),
    expectedDigest
  );
}
