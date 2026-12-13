import { HARNESS_STOP_QA_GATE } from "./harness-stop.js";
import type { EvidenceLedger } from "./evidence/evidence-ledger.js";
import type { EvidenceRecord } from "./evidence/types.js";
import { stripHarnessControlProse } from "./orchestrator/steering-echo-policy.js";
import { truncate } from "../utils/text-utils.js";

/** One-line gate summary on the rail and in the gate message. @provenance cap */
const QA_SUMMARY_CHARS = 320;

function clipSummary(text: string): string {
  return truncate(text.replace(/\s+/g, " ").trim(), QA_SUMMARY_CHARS, "");
}

/** Stalled identical-blocker completion attempts before hard stop, PER subject. */
export const MAX_QA_GATE_NUDGES = 2;
/**
 * Absolute verify/done nudges per submit and **per subject**, including progress
 * resets. Bounds “tiny improvement forever” loops while still rewarding real
 * progress.
 *
 * Per subject, not global: the completion chain has five branches with
 * incomparable blocker units, and counting them together meant a run that hit
 * each branch once and repaired each one correctly stood at the ceiling with
 * nothing actually wrong.
 */
export const MAX_QA_GATE_ABSOLUTE = 5; // @provenance cap

/**
 * Backstop across ALL subjects for one submit.
 *
 * Per-subject budgets can otherwise multiply across the outcome-aware Done
 * branches (open_work, final_auto_verify, recovery_obligation). Sized to the
 * branch count times the stalled limit, so it can only bind when genuinely
 * every branch is fighting.
 */
export const QA_GATE_BRANCH_COUNT = 3;
export const MAX_QA_GATE_TOTAL = QA_GATE_BRANCH_COUNT * MAX_QA_GATE_NUDGES;

export function formatVerificationRequirementTag(label: string): string {
  return `[${label}]`;
}

export function formatVerificationFixRequirement(
  label: string,
  summary: string,
  options: { followUp?: string } = {}
): string {
  return `${formatVerificationRequirementTag(label)} ${summary}${options.followUp ? ` ${options.followUp}` : ""}`;
}

export function formatProjectMapRequirement(
  preview: string,
  phase: "finish" | "continue" = "finish"
): string {
  const followUp =
    phase === "continue"
      ? "Run `workplan` with scope=project_map and action=check, then fix duplicates before adding more files."
      : "Run `workplan` with scope=project_map and action=check, then fix before finishing.";
  return formatVerificationFixRequirement("PROJECT MAP CHECK", preview, { followUp });
}

/**
 * One stalled reminder per open-work fingerprint, then the answer is delivered
 * with the residual list (`decideOpenWorkYield`). Progress refunds the budget,
 * so a run that keeps closing items is never cut short. The same for every act
 * class: stale todo bookkeeping, not unfinished work, was what kept act runs
 * redirecting up to five times before a blocked stop.
 */
export const OPEN_WORK_STALLED_LIMIT = 1;

/**
 * User-facing QA stop text must never leak host controls (repair packets,
 * AUTO VERIFY JSON, QA GATE nudges, internal action lists). Those stay on
 * system/run-control nudges for the model mid-loop.
 *
 * Mechanism: salvage structured verify substance first, then scrub via the
 * control-audience plane (`stripHarnessControlProse`) — do not grow a parallel
 * paraphrase/doctrine regex farm here.
 */
const USER_FACING_VERIFY_TAGS = ["PROJECT MAP CHECK"] as const;

function lineHasUserFacingVerifyTag(line: string): boolean {
  return USER_FACING_VERIFY_TAGS.some((tag) => line.startsWith(`[${tag}]`));
}

function looksLikeVerifyFailLine(line: string): boolean {
  return (
    /\bFAIL\b|error\(s\)/i.test(line) &&
    !/repair_required|required_next_action|forbidden_actions/i.test(line)
  );
}

export function summarizeQaFailureForUser(details: string): string {
  const lines = details
    .split(/\n+/)
    .map((line) => line.replace(/^\d+\.\s*/, "").trim())
    .filter(Boolean);

  const tagged = lines.filter(lineHasUserFacingVerifyTag).slice(0, 3);
  if (tagged.length > 0) {
    return clipSummary(tagged.join(" "));
  }

  const failLines = lines.filter(looksLikeVerifyFailLine).slice(0, 3);
  if (failLines.length > 0) {
    // Keep a short observed-error bullet when it follows a FAIL header.
    const extras = lines
      .filter((line) => line.startsWith("- ") || line.startsWith("`"))
      .slice(0, 2);
    return clipSummary([...failLines, ...extras].join(" "));
  }

  // `details` is harness-authored: leading `[TAG]` lines are chrome, not substance.
  const scrubbed = clipSummary(
    stripHarnessControlProse(details)
      .split("\n")
      .filter((line) => !/^\s*\[[A-Z][A-Z _—-]*[^\]]*\]/.test(line))
      .join(" ")
  );
  if (scrubbed && !/repair_required|required_next_action|forbidden_actions/i.test(scrubbed)) {
    return scrubbed;
  }
  return "Automated checks still report failures in the changed files.";
}

export function formatQaGateFailureStop(
  details: string,
  attempts: number = MAX_QA_GATE_NUDGES
): string {
  const summary = summarizeQaFailureForUser(details);
  const counted =
    Number.isFinite(attempts) && attempts > 0 ? Math.floor(attempts) : MAX_QA_GATE_NUDGES;
  return [
    HARNESS_STOP_QA_GATE(counted),
    "",
    "Workspace changes are kept. Automated checks are still red, so this is a status report — not a verified completion.",
    "",
    summary
  ].join("\n");
}

export const QA_CODE_FILE_RE =
  /\.(?:[cm]?[jt]sx?|svelte|vue|py|rs|go|java|kt|swift|c|cc|cpp|h|hpp|cs)$/i;
export const QA_WEB_FILE_RE = /\.(?:html?|css|scss|sass|less|[cm]?[jt]sx?|vue|svelte|astro|json)$/i;
export const QA_WEB_CONFIG_RE =
  /(?:^|\/)(?:package\.json|vite\.config\.[cm]?[jt]s|next\.config\.[cm]?[jt]s|nuxt\.config\.[cm]?[jt]s|astro\.config\.[cm]?[jt]s|tailwind\.config\.[cm]?[jt]s|postcss\.config\.[cm]?[jt]s|webpack\.config\.[cm]?[jt]s)$/i;
export const QA_PACKAGE_MANIFEST_RE =
  /(?:^|\/)(?:package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.(?:toml|lock)|go\.(?:mod|sum)|Gemfile(?:\.lock)?|composer\.(?:json|lock)|pyproject\.toml|requirements\.txt|poetry\.lock|uv\.lock)$/i;

export function hasPackageManifestChanges(changedFiles: string[]): boolean {
  return changedFiles.some((filePath) => QA_PACKAGE_MANIFEST_RE.test(filePath));
}

/**
 * Session harness meta — recovery obligations only.
 * Verification pass/fail is a query over the Evidence Ledger, not a boolean on this state.
 */
export interface QaGateState {
  /** The write tool's read-before-write guard refused a write; open until the path is re-read or written. */
  anchorRecoveryRequired?: boolean;
  anchorRecoveryPath?: string;
  /** A skill script's recovery block listed BLOCKING items — rerun it clean before done. */
  skillBuildRecoveryOpen?: boolean;
  skillBuildRecoverySummary?: string;
  /** `skillScriptKey` of the script that opened the obligation; only it can clear it. */
  skillBuildRecoveryScript?: string;
  /**
   * A fact check the model ran itself came back red. Open while the tree is
   * unchanged since (`writeEpoch`) and no later run of the same check passed.
   */
  failedFactCheck?: { checkId: string; summary: string; writeEpoch: number };
}

export function createQaGateState(): QaGateState {
  return {
    anchorRecoveryRequired: false,
    skillBuildRecoveryOpen: false
  };
}

/** Latest evidence outcome for a check id (sync session view; staleness uses hasFreshVerificationPass). */
export function latestEvidenceOutcome(
  ledger: EvidenceLedger | undefined,
  checkId: string
): Pick<EvidenceRecord, "outcome" | "summary" | "preexisting"> | null {
  if (!ledger) return null;
  let best: EvidenceRecord | null = null;
  for (const record of ledger.all()) {
    if (record.checkId !== checkId) continue;
    if (!best || record.at >= best.at) best = record;
  }
  return best
    ? {
        outcome: best.outcome,
        summary: best.summary,
        ...(best.preexisting ? { preexisting: true as const } : {})
      }
    : null;
}

export function isBrowserQaToolName(name: string): boolean {
  const normalized = name.toLowerCase();
  return (
    normalized.includes("browser") ||
    normalized.includes("playwright") ||
    normalized.includes("screenshot") ||
    normalized.includes("console") ||
    normalized.includes("page_")
  );
}
