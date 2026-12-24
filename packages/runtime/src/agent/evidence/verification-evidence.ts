import {
  hashEvidenceSubjects,
  hashEvidenceValue,
  hashesMatchForSubjects,
  EvidenceLedger
} from "./evidence-ledger.js";
import type {
  CheckSpec,
  EvidenceOutcome,
  EvidenceRecord,
  ModelCheckCall,
  Requirement
} from "./types.js";
import path from "node:path";
import { isBrowserVerificationInfrastructureFailure } from "../../tools/browser-verify/infrastructure-failure.js";
import { shouldRecordBrowserVerifyAsEvidenceSkip } from "../../tools/browser-verify/verify-evidence.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { normalizeWorkspaceRelPath } from "../../tools/workspace/workspace-scan-utils.js";

export const VERIFICATION_EPOCH = "workspace";

export const VERIFICATION_CHECK_IDS = new Set([
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_standalone_html_policy",
  "workspace_web_smoke",
  "workspace_browser_verify",
  "behavioral_verify",
  "workspace_package_security_check",
  "stack_runnable_preflight",
  "workspace_quality_scan",
  "workspace_perf_scan",
  "workspace_verify_project",
  "regression_ledger"
]);

/** Integration / asset / smoke — passing these is progress, not a cue to write more. */
export const GREEN_PROGRESS_CHECK_IDS = new Set([
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_web_smoke"
]);

export interface VerificationToolResult {
  name: string;
  content: string;
  /** The call's arguments as the model sent them; read only for a model-requested check. */
  args?: string;
  /** The workspace files the call really opened (`reportOpenedFiles`); absent = the tool did not say. */
  openedFiles?: readonly string[];
}

/** What a model-requested check asked for: its arguments, its page or URL, the tree it saw. */
export function modelCheckCall(
  name: string,
  argumentsJson: string,
  writeEpoch: number
): ModelCheckCall {
  const args = parseNormalizedToolArguments(argumentsJson, { toolName: name });
  const ordered = Object.keys(args)
    .sort()
    .map((key) => [key, args[key]]);
  const field = (key: string): string => {
    const value: unknown = args[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const page = normalizeWorkspaceRelPath(field("html_path"));
  const target = name === "workspace_browser_verify" ? page || field("url") : "";
  return {
    argsHash: hashEvidenceValue(ordered),
    ...(target ? { target } : {}),
    writeEpoch
  };
}

/** Files only a page load can vouch for: another page, or a stylesheet no checked page used. */
const PAGE_ONLY_FILE_RE = /\.(?:html?|css)$/i;

/**
 * What a model's check vouches for: every changed file, minus the pages and
 * stylesheets it says it never opened. Other files (docs, manifests, scripts a
 * page never loads) stay covered: no page check could ever open them.
 */
function subjectOfOpenedFiles(
  workspaceRoot: string,
  changed: readonly string[],
  opened: readonly string[] | undefined
): readonly string[] {
  if (!opened?.length) return changed;
  const absolute = (file: string): string => path.resolve(workspaceRoot, file);
  const openedAbsolute = new Set(opened.map(absolute));
  return changed.filter(
    (file) => !PAGE_ONLY_FILE_RE.test(file) || openedAbsolute.has(absolute(file))
  );
}

export function verificationCheckSpec(name: string): CheckSpec {
  return { id: name, runner: name, args: {}, version: "1" };
}

/**
 * A final-tier result whose every failure predates the run: not blocking, but
 * recorded as a pre-existing failure, never as a pass.
 */
export function preexistingFailureResult(summary: string): string {
  return JSON.stringify({ success: true, partial: true, preexisting: true, summary });
}

export function outcomeFromVerificationResult(raw: string): {
  outcome: EvidenceOutcome;
  summary: string;
  preexisting?: true;
  unrunTestsOnly?: true;
} {
  try {
    const parsed = JSON.parse(raw) as {
      success?: boolean;
      partial?: boolean;
      preexisting?: boolean;
      unrun_tests_only?: boolean;
      summary?: unknown;
    };
    const summary = typeof parsed.summary === "string" ? parsed.summary : "Verification completed.";
    if (isBrowserVerificationInfrastructureFailure(raw)) {
      return { outcome: "skip", summary };
    }
    // FIXATION / VERIFY LOOP CAP: stop burning Done on the same auto-assert.
    // Product still sees failure in the tool result; evidence treats it as skip
    // so smoke + CTA ladder can complete (behavioral-verify-ladder).
    if (shouldRecordBrowserVerifyAsEvidenceSkip(raw)) {
      return {
        outcome: "skip",
        summary:
          typeof parsed.summary === "string" && parsed.summary.trim()
            ? parsed.summary
            : "Browser verify fixation/loop-cap — waived for done evidence; use smoke + explicit asserts or report risk."
      };
    }
    if (parsed.success === true && parsed.partial !== true) return { outcome: "pass", summary };
    if (parsed.partial === true) {
      return {
        outcome: "partial",
        summary,
        ...(parsed.success === true && parsed.preexisting === true
          ? { preexisting: true as const }
          : {}),
        ...(parsed.unrun_tests_only === true ? { unrunTestsOnly: true as const } : {})
      };
    }
    return { outcome: "fail", summary };
  } catch {
    if (isBrowserVerificationInfrastructureFailure(raw)) {
      return { outcome: "skip", summary: "Browser verify unavailable (infrastructure)." };
    }
    // No verdict is not a waiver: only a recognised cause earns `skip`.
    return { outcome: "unknown", summary: "Verification returned an unreadable result." };
  }
}

export function isPassingGreenProgressCheck(name: string, content: string): boolean {
  if (!GREEN_PROGRESS_CHECK_IDS.has(name)) return false;
  return outcomeFromVerificationResult(content).outcome === "pass";
}

/**
 * Book the verification results of one tool batch. `modelCall` marks the
 * results as checks the model asked for: each keeps its call, and one that
 * says which files it opened does not vouch for other pages or stylesheets.
 * Harness-run and sub-agent results cover every changed file.
 */
export async function recordVerificationEvidence(options: {
  ledger: EvidenceLedger;
  workspaceRoot: string;
  subjects: string[];
  results: readonly VerificationToolResult[];
  modelCall?: { writeEpoch: number };
  epoch?: string;
  agentId?: string;
  parentId?: string;
}): Promise<EvidenceRecord[]> {
  const changed = [...new Set(options.subjects)].sort();
  const changedHashes = await hashEvidenceSubjects(options.workspaceRoot, changed);
  return options.results
    .filter((result) => VERIFICATION_CHECK_IDS.has(result.name))
    .map((result) => {
      const spec = verificationCheckSpec(result.name);
      const parsed = outcomeFromVerificationResult(result.content);
      const call =
        options.modelCall && result.args !== undefined
          ? modelCheckCall(result.name, result.args, options.modelCall.writeEpoch)
          : undefined;
      const subject = call
        ? subjectOfOpenedFiles(options.workspaceRoot, changed, result.openedFiles)
        : changed;
      return options.ledger.append({
        checkId: spec.id,
        checkVersion: spec.version,
        subject: [...subject],
        outcome: parsed.outcome,
        summary: parsed.summary,
        ...(parsed.preexisting ? { preexisting: true as const } : {}),
        ...(parsed.unrunTestsOnly ? { unrunTestsOnly: true as const } : {}),
        identity: {
          subjectHashes: Object.fromEntries(subject.map((file) => [file, changedHashes[file]!])),
          checkArgsHash: hashEvidenceValue(spec.args),
          epoch: options.epoch ?? VERIFICATION_EPOCH
        },
        ...(call ? { call } : {}),
        ...(options.agentId ? { agentId: options.agentId } : {}),
        ...(options.parentId ? { parentId: options.parentId } : {})
      });
    });
}

/** The same page or URL; a call that named none ran on the detected entry page and answers for any. */
function answersTarget(later: ModelCheckCall, red: ModelCheckCall): boolean {
  return !later.target || !red.target || later.target === red.target;
}

/**
 * The checks the model asked for that are still red on the tree it ran them
 * on: failed in this run at the current write epoch and not answered since by a
 * run of the same check on the same page or URL that did anything but fail.
 * Newest red per check and target; the caller decides which checks count.
 */
export function openFailedChecks(
  ledger: EvidenceLedger,
  writeEpoch: number,
  countsAsFactCheck: (checkId: string) => boolean
): EvidenceRecord[] {
  const records = ledger.all();
  return records.filter((record, index) => {
    const { call } = record;
    if (!call || record.outcome !== "fail" || call.writeEpoch !== writeEpoch) return false;
    if (!countsAsFactCheck(record.checkId)) return false;
    return !records
      .slice(index + 1)
      .some(
        (later) =>
          later.call !== undefined &&
          answersTarget(later.call, call) &&
          later.checkId === record.checkId &&
          later.outcome !== "unknown"
      );
  });
}

/**
 * How many times in a row the model's identical check (same arguments) passed
 * on the current tree, with the newest summary; null when the newest readable
 * run of it on this tree was not a pass. A write moves the epoch and starts the count over.
 */
export function repeatedModelPass(
  ledger: EvidenceLedger,
  checkId: string,
  call: ModelCheckCall
): { passes: number; summary: string } | null {
  const same = ledger
    .all()
    .filter(
      (record) =>
        record.checkId === checkId &&
        record.outcome !== "unknown" &&
        record.call?.argsHash === call.argsHash &&
        record.call.writeEpoch === call.writeEpoch
    );
  let passes = 0;
  while (passes < same.length && same[same.length - 1 - passes]!.outcome === "pass") passes += 1;
  return passes > 0 ? { passes, summary: same[same.length - 1]!.summary } : null;
}

interface FreshVerificationOptions {
  ledger: EvidenceLedger;
  workspaceRoot: string;
  checkId: string;
  subjects: string[];
  epoch?: string;
}

export async function hasFreshVerificationPass(
  options: FreshVerificationOptions
): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  return hasFreshPassWithHashes(
    options,
    subject,
    await hashEvidenceSubjects(options.workspaceRoot, subject)
  );
}

function hasFreshPassWithHashes(
  options: FreshVerificationOptions,
  subject: string[],
  subjectHashes: Record<string, string>
): boolean {
  return options.ledger.hasFreshPass({
    checkIds: [options.checkId],
    subject,
    identity: {
      subjectHashes,
      checkArgsHash: hashEvidenceValue(verificationCheckSpec(options.checkId).args),
      epoch: options.epoch ?? VERIFICATION_EPOCH
    }
  });
}

/**
 * Whether the newest run of the check over these files, as they are now, came
 * out partial for no other reason than tests that cannot run here.
 */
export async function hasFreshUnrunTestsOnly(options: FreshVerificationOptions): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  const hashes = await hashEvidenceSubjects(options.workspaceRoot, subject);
  const epoch = options.epoch ?? VERIFICATION_EPOCH;
  const latest = options.ledger
    .all()
    .filter(
      (record) =>
        record.checkId === options.checkId &&
        record.identity.epoch === epoch &&
        subject.every((file) => record.subject.includes(file)) &&
        hashesMatchForSubjects(record.identity.subjectHashes, hashes, subject)
    )
    .at(-1);
  return latest?.unrunTestsOnly === true;
}

/** Pass or infrastructure skip — both remove the check from the subtractive planner. */
export async function hasFreshVerificationSatisfied(
  options: FreshVerificationOptions
): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  const subjectHashes = await hashEvidenceSubjects(options.workspaceRoot, subject);
  return (
    hasFreshPassWithHashes(options, subject, subjectHashes) ||
    hasFreshSkipWithHashes(options, subject, subjectHashes)
  );
}

export async function hasFreshVerificationSkip(
  options: FreshVerificationOptions
): Promise<boolean> {
  const subject = [...new Set(options.subjects)].sort();
  return hasFreshSkipWithHashes(
    options,
    subject,
    await hashEvidenceSubjects(options.workspaceRoot, subject)
  );
}

function hasFreshSkipWithHashes(
  options: FreshVerificationOptions,
  subject: string[],
  subjectHashes: Record<string, string>
): boolean {
  const checkArgsHash = hashEvidenceValue(verificationCheckSpec(options.checkId).args);
  const epoch = options.epoch ?? VERIFICATION_EPOCH;
  return options.ledger.all().some((record) => {
    if (record.outcome !== "skip" || record.checkId !== options.checkId) return false;
    if (!subject.every((path) => record.subject.includes(path))) return false;
    if (record.identity.epoch !== epoch) return false;
    if (record.identity.checkArgsHash !== checkArgsHash) return false;
    // Same narrowing as `hasFreshPass` — a skip about A survives a write to B.
    // Kept in sync deliberately: an infra waiver that expires for unrelated
    // reasons produces a blocker without a finding.
    return hashesMatchForSubjects(record.identity.subjectHashes, subjectHashes, subject);
  });
}

/** Browser/behavioral verify waived because Chromium/Playwright is unavailable. */
export async function isBrowserVerifyInfrastructureWaived(options: {
  ledger: EvidenceLedger;
  workspaceRoot: string;
  subjects: string[];
}): Promise<boolean> {
  const browserSkip = await hasFreshVerificationSkip({
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    checkId: "workspace_browser_verify",
    subjects: options.subjects
  });
  if (browserSkip) return true;
  return hasFreshVerificationSkip({
    ledger: options.ledger,
    workspaceRoot: options.workspaceRoot,
    checkId: "behavioral_verify",
    subjects: options.subjects
  });
}

export function requirementForVerification(checkId: string, subject: string[]): Requirement {
  return {
    id: `verification:${checkId}:${[...subject].sort().join(",")}`,
    subject: [...new Set(subject)].sort(),
    checkRefs: [checkId],
    origin: "harness"
  };
}
