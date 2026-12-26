/**
 * Asks the user before an active skill's hooks run, records the answer in the
 * user-level store (`skill-hook-trust-store.ts`) and arms approved skills with
 * their host-owned snapshot (`skill-hook-snapshot.ts`).
 *
 * The question travels the existing runtime→GUI channel (`ParkUserInput` →
 * `pendingUserInput`, the same pause MCP elicitation and `request_user_input`
 * use) — no second consent protocol. Consent covers only what the question
 * showed verbatim: every runnable command appears whole in a code block
 * (`planSkillHooks` never lets a command run that a dialog could not show),
 * with its declared matcher and the Mokun tools it resolves to, and the paths
 * Mokun substitutes for its path placeholders.
 *
 * Answers: only the explicit "approve" option grants — it snapshots the
 * package (the copy must reproduce the shown version byte for byte), records
 * the trust hash and prunes older snapshots. An approval that cannot be
 * pinned (the package changed, a link does not resolve inside the copy) is
 * told to the user (`notify`), never only logged. An explicit "deny" is remembered
 * for that package version until Mokun restarts. A cancelled, stopped,
 * timed-out or failed question grants nothing and is not remembered: the next
 * activation asks again. Approval is never cached here — the store is re-read,
 * so an external revoke takes effect at the next check. Nothing the model
 * writes can answer the question.
 *
 * `SkillHookConsent` is the runner's `SkillHookSource`. Activation
 * (`groups(scope, { recheck: true })` via `ProjectHookRunner.prepareSkillHooks`)
 * re-checks the live package; hook events reuse the armed snapshot without
 * re-hashing the workspace, and `verify()` re-checks each group's tag against
 * the store and the snapshot manifest.
 */

import { randomUUID } from "node:crypto";

import type {
  MokunHookGroupsByEvent,
  HookTrustScope,
  SkillHookGroupsOptions,
  SkillHookSource,
  SkillHookTrustTag
} from "../hooks/hook-config-types.js";
import { renderBasePhrase } from "../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import { phrasedQuestion } from "../display-catalog/user-input-phrases.js";
import type { NoticeArgsByKind } from "../contracts/notice-types.js";
import type { ParkUserInput } from "../mcp/mcp-elicitation.js";
import { canonicalJson } from "../utils/canonical-json.js";
import {
  createSkillHookSnapshot,
  defaultSkillHookSnapshotsRoot,
  describeSkillHookSnapshot,
  pruneSkillHookSnapshots,
  readSkillHookSnapshot,
  skillHookSnapshotPackageDir
} from "./skill-hook-snapshot.js";
import {
  buildSkillHookGroups,
  planSkillHooks,
  resolveSkillHookStatus,
  type ArmedSkillHooks,
  type SkillHookOwner,
  type SkillHookPlanEntry,
  type SkillHookRunPaths
} from "./skill-hooks.js";
import {
  grantSkillHookTrust,
  isSkillHookTrusted,
  listSkillHookTrust,
  revokeSkillHookTrust
} from "./skill-hook-trust-store.js";
import {
  SKILL_HOOK_APPROVE_OPTION,
  SKILL_HOOK_DENY_OPTION,
  skillHookConsentQuestionPhrase
} from "./skill-hook-consent-question.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { getSkillStateDir } from "../utils/skill-paths.js";

export interface SkillHookConsentOptions {
  /** Active skills (read on every hook run). */
  activeSkills: () => readonly SkillHookOwner[];
  /** Runtime→GUI question channel; without it nothing is asked and unapproved hooks stay off. */
  ask?: ParkUserInput | undefined;
  /** After the user answered — the skill's injected notice must re-render. */
  onDecision?: (() => void) | undefined;
  /** Known MCP server ids, so a hook scoped to server `a` never fires on server `a_b`. */
  mcpServerIds?: (() => Iterable<string>) | undefined;
  /** Where approved packages are snapshotted (default `~/.mokun/skill-hook-snapshots`). */
  snapshotsRoot?: string | undefined;
  /** User-visible `skill_hook_consent` notice — an approval that could not be pinned. */
  notify?: ((notice: NoticeArgsByKind["skill_hook_consent"]) => void) | undefined;
}

type ConsentAnswer = "approve" | "deny" | "none";

function armKey(skill: SkillHookOwner, scope: HookTrustScope): string {
  return [scope.workspaceRoot, skill.id, skill.sourceDir, canonicalJson(skill.hooks ?? {})].join(
    "\0"
  );
}

export class SkillHookConsent implements SkillHookSource {
  /** Activation result per skill declaration: armed snapshot, or null (not running). */
  private readonly armed = new Map<string, ArmedSkillHooks | null>();
  /** `<workspace>\0<skill>\0<trust hash>` the user explicitly declined this runtime. */
  private readonly declined = new Set<string>();
  /** Open questions, so concurrent checks of one version share one (the ask queue orders the rest). */
  private readonly asking = new Map<string, Promise<ConsentAnswer>>();

  private readonly snapshotsRoot: string;

  constructor(private readonly options: SkillHookConsentOptions) {
    this.snapshotsRoot = options.snapshotsRoot ?? defaultSkillHookSnapshotsRoot();
  }

  async groups(
    scope: HookTrustScope,
    options: SkillHookGroupsOptions = {}
  ): Promise<MokunHookGroupsByEvent> {
    if (options.recheck) this.armed.clear();
    const skills = this.options.activeSkills().filter((skill) => skill.hooks);
    if (skills.length === 0) return {};
    const armed: ArmedSkillHooks[] = [];
    for (const skill of skills) {
      const entry = await this.arm(skill, scope);
      if (entry) armed.push(entry);
    }
    return buildSkillHookGroups(armed, this.options.mcpServerIds?.() ?? []);
  }

  verify(tag: SkillHookTrustTag, scope: HookTrustScope): boolean {
    return (
      isSkillHookTrusted(scope.workspaceRoot, tag.skillId, tag.trustHash, scope.configDir) &&
      readSkillHookSnapshot(this.snapshotsRoot, scope.workspaceRoot, tag.skillId, tag.trustHash) !==
        undefined
    );
  }

  private async arm(skill: SkillHookOwner, scope: HookTrustScope): Promise<ArmedSkillHooks | null> {
    const key = armKey(skill, scope);
    if (this.armed.has(key)) return this.armed.get(key) ?? null;
    const result = await this.resolve(skill, scope);
    this.armed.set(key, result);
    return result;
  }

  /** Check the live package; ask when it is eligible, unapproved and not declined. */
  private async resolve(
    skill: SkillHookOwner,
    scope: HookTrustScope
  ): Promise<ArmedSkillHooks | null> {
    const status = resolveSkillHookStatus(
      skill,
      scope.workspaceRoot,
      scope.configDir,
      this.snapshotsRoot
    );
    if (status.reason === "trusted") return this.snapshotFor(skill, status.trustHash, scope);
    const ask = this.options.ask;
    if (status.reason !== "untrusted" || !ask) return null;
    // Planned for the copy the approval will create, so the question shows the
    // exact paths and only commands whose paths can be inserted safely.
    const paths = this.runPaths(skill, status.trustHash, scope);
    if (!paths) return null;
    const plan = planSkillHooks(skill, paths);
    if (!plan.some((entry) => entry.runs)) return null; // nothing could run: nothing to ask
    const key = `${scope.workspaceRoot}\0${skill.id}\0${status.trustHash}`;
    if (this.declined.has(key)) return null;
    let answer = this.asking.get(key);
    if (!answer) {
      answer = this.askUser(ask, skill, plan, paths);
      this.asking.set(key, answer);
    }
    let result: ConsentAnswer;
    try {
      result = await answer;
    } finally {
      this.asking.delete(key);
    }
    if (result === "deny") this.declined.add(key);
    if (result !== "approve") return null;
    const armed = this.snapshotFor(skill, status.trustHash, scope);
    if (armed) {
      grantSkillHookTrust(scope.workspaceRoot, skill.id, status.trustHash, scope.configDir);
      pruneSkillHookSnapshots(this.snapshotsRoot, scope.workspaceRoot, skill.id, status.trustHash);
    }
    this.options.onDecision?.();
    return armed;
  }

  private runPaths(
    skill: SkillHookOwner,
    trustHash: string,
    scope: HookTrustScope
  ): SkillHookRunPaths | undefined {
    const packageDir = skillHookSnapshotPackageDir(
      this.snapshotsRoot,
      scope.workspaceRoot,
      skill.id,
      trustHash
    );
    return packageDir ? { packageDir, workspaceRoot: scope.workspaceRoot } : undefined;
  }

  /**
   * The approved version's snapshot, created (and verified against the hash)
   * when missing, planned against that copy. A failure keeps the hooks off and
   * is told to the user.
   */
  private snapshotFor(
    skill: SkillHookOwner,
    trustHash: string,
    scope: HookTrustScope
  ): ArmedSkillHooks | null {
    let packageDir = readSkillHookSnapshot(
      this.snapshotsRoot,
      scope.workspaceRoot,
      skill.id,
      trustHash
    );
    if (!packageDir) {
      const created = createSkillHookSnapshot({
        skill,
        trustHash,
        workspaceRoot: scope.workspaceRoot,
        snapshotsRoot: this.snapshotsRoot
      });
      if (!created.ok) {
        console.warn(
          `[hooks] skill ${skill.id}: hooks stay off (${created.reason}: ${created.detail})`
        );
        this.options.notify?.({ skill: skill.id, reason: created.reason, detail: created.detail });
        return null;
      }
      packageDir = created.packageDir;
    }
    const plan = planSkillHooks(skill, { packageDir, workspaceRoot: scope.workspaceRoot });
    return {
      skillId: skill.id,
      trustHash,
      packageDir,
      stateDir: getSkillStateDir(skill.id, skill),
      plan
    };
  }

  private async askUser(
    ask: ParkUserInput,
    skill: SkillHookOwner,
    plan: readonly SkillHookPlanEntry[],
    paths: SkillHookRunPaths
  ): Promise<ConsentAnswer> {
    let answer: ConsentAnswer = "none";
    try {
      const resolution = await ask({
        id: randomUUID(),
        steps: [
          {
            id: "skill-hooks",
            kind: "choice",
            ...phrasedQuestion({
              question: skillHookConsentQuestionPhrase(skill, plan, paths),
              options: [{ ...SKILL_HOOK_APPROVE_OPTION }, { ...SKILL_HOOK_DENY_OPTION }]
            }),
            allowFreeform: false
          }
        ]
      });
      answer = classifyAnswer(resolution?.answers[0]);
    } catch (error) {
      console.warn(
        `[hooks] skill hook consent for ${skill.id} failed: ${unknownErrorMessage(error)}`
      );
    }
    if (answer !== "approve") this.options.onDecision?.();
    return answer;
  }
}

function classifyAnswer(answer: { answer: string; optionId?: string } | undefined): ConsentAnswer {
  if (!answer) return "none";
  // Clients answer by option id; a bare answer is the base label (older clients).
  const matches = (option: { id: string; label: DisplayPhrase }): boolean =>
    answer.optionId === option.id ||
    (answer.optionId === undefined && answer.answer === renderBasePhrase(option.label));
  if (matches(SKILL_HOOK_APPROVE_OPTION)) return "approve";
  if (matches(SKILL_HOOK_DENY_OPTION)) return "deny";
  return "none";
}

/** One approved skill package in a workspace (Settings / IPC listing). */
export interface SkillHookApproval {
  skillId: string;
  trustHash: string;
  /** Package path recorded with the snapshot; absent when no snapshot exists yet. */
  sourceDir?: string;
}

/** Skill-hook approvals the user gave for `workspaceRoot`. */
export function listSkillHookApprovals(
  workspaceRoot: string,
  configDir: string,
  snapshotsRoot: string = defaultSkillHookSnapshotsRoot()
): SkillHookApproval[] {
  return Object.entries(listSkillHookTrust(workspaceRoot, configDir))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([skillId, trustHash]) => {
      const snapshot = describeSkillHookSnapshot(snapshotsRoot, workspaceRoot, skillId, trustHash);
      return { skillId, trustHash, ...(snapshot ? { sourceDir: snapshot.sourceDir } : {}) };
    });
}

/**
 * Withdraw one skill's hook approval in `workspaceRoot` and delete its
 * snapshots. Running groups stop at once (`verify` re-reads the store); the
 * next activation asks again.
 */
export function revokeSkillHookApproval(
  workspaceRoot: string,
  skillId: string,
  configDir: string,
  snapshotsRoot: string = defaultSkillHookSnapshotsRoot()
): { revoked: boolean } {
  const revoked = revokeSkillHookTrust(workspaceRoot, skillId, configDir);
  pruneSkillHookSnapshots(snapshotsRoot, workspaceRoot, skillId);
  return { revoked };
}
