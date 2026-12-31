import { writeFile as writeFileAsync } from "node:fs/promises";

import { validateSandbox } from "../workspace/guards.js";
import { describeEditedRegion } from "../utils/replacers.js";
import {
  INVALID_REPAIR_ATTEMPTS_BEFORE_STALL,
  MAX_BEST_CANDIDATE_BYTES,
  MAX_BEST_CANDIDATE_FILES
} from "./code-repair-policy.js";
import {
  analyzeSourceDiagnostics,
  isDiagnosable,
  type PostEditDiagnosticResult
} from "./post-edit-diagnostics.js";
import { currentToolCallSignal } from "../utils/tool-call-context.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { DIAGNOSTIC_TEMP_PATH_RE } from "./diagnostic-temp-path.js";
import { renderRepairReport, type RepairReport } from "./repair-report.js";

export interface CodeRepairAfterWriteInput {
  workspaceRoot: string;
  relativePath: string;
  /** File content before the write, or null when the file did not exist. */
  preWriteContent: string | null;
  /** File content after the write (authoritative — may differ from disk if inner tool lied). */
  postWriteContent: string;
}

export interface CodeRepairAfterWriteResult {
  /** Extra text appended to the tool result: `report` rendered. */
  suffix: string;
  /** What the evaluation found; null when there is nothing to tell the model. */
  report: RepairReport | null;
  /** True when the edit was rolled back to pre-write content. */
  rolledBack: boolean;
  postDiagnostics: PostEditDiagnosticResult;
  baselineDiagnostics: PostEditDiagnosticResult;
}

/** Existing checkpoint owner notified when automatic repair mutates disk. */
export interface RepairCheckpointRecorder {
  recordBeforeWrite(filePath: string): void;
  recordAfterWrite?(filePath: string): void;
  recordAfterWriteBatch?(filePaths: string[]): void;
}

type RollbackOutcome =
  | { state: "kept" }
  | { state: "restored"; repeat: boolean; post: PostEditDiagnosticResult }
  | { state: "failed"; result: CodeRepairAfterWriteResult };

interface BestCandidate {
  content: string;
  errorCount: number;
}

const UNBOUND_ROLLBACK_LIMIT_PER_SUBJECT = 3; // @provenance cap

/**
 * `node --check` names the scratch file it compiled. That file is deleted
 * before the model reads the result, so the report must name the project path.
 */
function rejectedEditDiagnostics(report: string, relativePath: string): string {
  return report.replace(DIAGNOSTIC_TEMP_PATH_RE, () => relativePath.replace(/\\/g, "/"));
}

/**
 * Per-run repair state: regression rollback, stall detection, best-known-good snapshots
 * across multi-file writes.
 */
export class CodeRepairSession {
  private bestByPath = new Map<string, BestCandidate>();
  private stallAttempts = new Map<string, number>();
  private unboundRollbackAttempts = new Map<string, number>();
  /** Error fingerprints already rolled back, per file — names repeats to the model. */
  private rolledBackFingerprints = new Map<string, Set<string>>();
  private rollbackArmed?: () => boolean;
  /** Whether a tool is on this request's surface; a note names only tools the model has. */
  private offersTool: (name: string) => boolean = () => false;
  private authorizeRollback?: (input: {
    subject: string;
    cause: string;
    remedy: string;
  }) => boolean | undefined;

  constructor(private readonly checkpointRecorder?: RepairCheckpointRecorder) {}

  setRecoveryAuthorizer(
    authorize: (input: { subject: string; cause: string; remedy: string }) => boolean | undefined
  ): void {
    this.authorizeRollback = authorize;
  }

  setToolOffer(offers: (name: string) => boolean): void {
    this.offersTool = offers;
  }

  /** Serving-class gate for diagnostic-regression rollback (edit-recovery limits). */
  setDiagnosticRollbackArmed(armed: () => boolean): void {
    this.rollbackArmed = armed;
  }

  reset(): void {
    this.bestByPath.clear();
    this.stallAttempts.clear();
    this.unboundRollbackAttempts.clear();
    this.rolledBackFingerprints.clear();
  }

  async evaluateAfterWrite(input: CodeRepairAfterWriteInput): Promise<CodeRepairAfterWriteResult> {
    const { workspaceRoot, relativePath, preWriteContent, postWriteContent } = input;

    if (!isDiagnosable(relativePath, workspaceRoot)) {
      return emptyResult();
    }

    const baseline =
      preWriteContent !== null
        ? await analyzeSourceDiagnostics(workspaceRoot, relativePath, preWriteContent)
        : emptyDiagnostics();

    let post = await analyzeSourceDiagnostics(workspaceRoot, relativePath, postWriteContent);
    let rolledBack = false;
    let activeContent = postWriteContent;
    const postErrorCountBeforeRollback = post.errorCount;
    const rejectedReport = post.report;

    // Only parse-level breakage rolls an edit back: a type error is often the
    // intermediate state of a multi-file change, and the syntax checker needs no language
    // server, so the comparison is always fresh. Type errors are reported with their delta.
    const worsened = preWriteContent !== null && post.syntaxErrorCount > baseline.syntaxErrorCount;
    // A stopped call has answered already: what it wrote stays as it said.
    const rollbackArmed = !currentToolCallSignal()?.aborted && (this.rollbackArmed?.() ?? true);
    let repeat = false;

    if (worsened && preWriteContent !== null && rollbackArmed) {
      const outcome = await this.rollBackIfAllowed({
        workspaceRoot,
        relativePath,
        preWriteContent,
        baseline,
        post
      });
      if (outcome.state === "failed") return outcome.result;
      if (outcome.state === "restored") {
        rolledBack = true;
        activeContent = preWriteContent;
        repeat = outcome.repeat;
        post = outcome.post;
      }
    } else if (post.lspFresh) {
      this.maybeRecordBestCandidate(relativePath, activeContent, post.errorCount);
    }

    const report: RepairReport = {
      path: relativePath,
      revertOffered: this.offersTool("workspace_revert")
    };
    const rollback = describeRollback({
      rolledBack,
      repeat,
      revertible: worsened && rollbackArmed,
      relativePath,
      preWriteContent,
      postWriteContent,
      baselineErrors: baseline.errorCount,
      errorsBeforeRollback: postErrorCountBeforeRollback,
      errorsNow: post.errorCount,
      rejectedReport
    });
    if (rollback) report.rollback = rollback;

    describeRemainingErrors(report, baseline, post, rolledBack);

    this.trackStall(report, relativePath, post, activeContent);

    const suffix = renderRepairReport(report);
    return {
      suffix,
      report: suffix ? report : null,
      rolledBack,
      postDiagnostics: post,
      baselineDiagnostics: baseline
    };
  }

  private async rollBackIfAllowed(input: {
    workspaceRoot: string;
    relativePath: string;
    preWriteContent: string;
    baseline: PostEditDiagnosticResult;
    post: PostEditDiagnosticResult;
  }): Promise<RollbackOutcome> {
    const { workspaceRoot, relativePath, preWriteContent, baseline, post } = input;
    const authorization = this.authorizeRollback?.({
      subject: relativePath,
      cause: `diagnostic errors increased ${baseline.errorCount} -> ${post.errorCount}`,
      remedy: "restore the file to its pre-write contents"
    });
    const rollbackAllowed = authorization ?? this.consumeUnboundRollbackBudget(relativePath);
    if (!rollbackAllowed) return { state: "kept" };
    try {
      await restoreFile(workspaceRoot, relativePath, preWriteContent, this.checkpointRecorder);
      const seen = this.rolledBackFingerprints.get(relativePath) ?? new Set<string>();
      const repeat = Boolean(post.fingerprint) && seen.has(post.fingerprint);
      if (post.fingerprint) seen.add(post.fingerprint);
      this.rolledBackFingerprints.set(relativePath, seen);
      const restored = await analyzeSourceDiagnostics(workspaceRoot, relativePath, preWriteContent);
      return { state: "restored", repeat, post: restored };
    } catch (error) {
      const failed: RepairReport = {
        path: relativePath,
        rollback: { state: "failed", message: unknownErrorMessage(error) },
        revertOffered: this.offersTool("workspace_revert")
      };
      return {
        state: "failed",
        result: {
          suffix: renderRepairReport(failed),
          report: failed,
          rolledBack: false,
          postDiagnostics: post,
          baselineDiagnostics: baseline
        }
      };
    }
  }

  /** Counts repeats of one file's error set; a repeat past the limit is a stall. */
  private trackStall(
    report: RepairReport,
    relativePath: string,
    post: PostEditDiagnosticResult,
    activeContent: string
  ): void {
    const stallKey = repairStallKey(relativePath, post.fingerprint);
    if (post.errorCount > 0 && post.fingerprint) {
      const attempts = (this.stallAttempts.get(stallKey) ?? 0) + 1;
      this.stallAttempts.set(stallKey, attempts);
      if (attempts >= INVALID_REPAIR_ATTEMPTS_BEFORE_STALL) {
        report.stall = { attempts };
        const best = this.bestByPath.get(relativePath);
        if (best && best.errorCount < post.errorCount && best.content !== activeContent) {
          report.stall.best = { errorCount: best.errorCount };
        }
      }
    } else if (post.errorCount === 0) {
      for (const key of [...this.stallAttempts.keys()]) {
        if (key.startsWith(`${relativePath}::`)) {
          this.stallAttempts.delete(key);
        }
      }
    }
  }

  private maybeRecordBestCandidate(
    relativePath: string,
    content: string,
    errorCount: number
  ): void {
    if (Buffer.byteLength(content, "utf8") > MAX_BEST_CANDIDATE_BYTES) return;

    const existing = this.bestByPath.get(relativePath);
    if (existing && existing.errorCount <= errorCount) return;

    if (!existing && this.bestByPath.size >= MAX_BEST_CANDIDATE_FILES) return;

    this.bestByPath.set(relativePath, { content, errorCount });
  }

  /**
   * Conservative fallback used only while no orchestrator recovery authorizer
   * is bound. The orchestrator's RecoveryEngine remains the normal owner.
   */
  private consumeUnboundRollbackBudget(subject: string): boolean {
    const attempts = this.unboundRollbackAttempts.get(subject) ?? 0;
    if (attempts >= UNBOUND_ROLLBACK_LIMIT_PER_SUBJECT) return false;
    this.unboundRollbackAttempts.set(subject, attempts + 1);
    return true;
  }
}

function describeRollback(input: {
  rolledBack: boolean;
  repeat: boolean;
  /** The edit broke the parse and rollback is armed for this serving class. */
  revertible: boolean;
  relativePath: string;
  preWriteContent: string | null;
  postWriteContent: string;
  baselineErrors: number;
  errorsBeforeRollback: number;
  errorsNow: number;
  rejectedReport: string | null;
}): RepairReport["rollback"] {
  const { rejectedReport, relativePath, preWriteContent, postWriteContent } = input;
  if (input.rolledBack) {
    return {
      state: "restored",
      baselineErrors: input.baselineErrors,
      rejectedErrors: input.errorsBeforeRollback,
      repeat: input.repeat,
      rejectedReport: rejectedReport ? rejectedEditDiagnostics(rejectedReport, relativePath) : null,
      rejectedRegion: preWriteContent
        ? (describeEditedRegion(preWriteContent, postWriteContent)?.text ?? null)
        : null
    };
  }
  if (input.revertible) {
    // Budget spent: fail open — the edit stays, the errors below say what to fix.
    return { state: "off", baselineErrors: input.baselineErrors, errors: input.errorsNow };
  }
  return undefined;
}

function describeRemainingErrors(
  report: RepairReport,
  baseline: PostEditDiagnosticResult,
  post: PostEditDiagnosticResult,
  rolledBack: boolean
): void {
  const grew =
    !rolledBack && baseline.lspFresh && post.lspFresh && post.errorCount > baseline.errorCount;
  // Only new errors ask for a fix: hints and warnings in the report, or
  // errors the file had before the edit, are not this edit's to repair.
  const newErrors =
    post.errorCount > 0 && (!baseline.lspFresh || post.errorCount > baseline.errorCount);
  if (grew) report.delta = { baseline: baseline.errorCount, errors: post.errorCount };
  if (post.report && newErrors) report.errors = errorLinesOf(post.report);
}

function repairStallKey(relativePath: string, fingerprint: string): string {
  return `${relativePath}::${fingerprint}`;
}

async function restoreFile(
  workspaceRoot: string,
  relativePath: string,
  content: string,
  checkpointRecorder?: RepairCheckpointRecorder
): Promise<void> {
  const absPath = validateSandbox(workspaceRoot, relativePath);
  checkpointRecorder?.recordBeforeWrite(relativePath);
  await writeFileAsync(absPath, content, "utf8");
  checkpointRecorder?.recordAfterWrite?.(relativePath);
}

function emptyDiagnostics(): PostEditDiagnosticResult {
  return {
    report: null,
    errorCount: 0,
    syntaxErrorCount: 0,
    warningCount: 0,
    fingerprint: "",
    lspFresh: true
  };
}

function emptyResult(): CodeRepairAfterWriteResult {
  return {
    suffix: "",
    report: null,
    rolledBack: false,
    postDiagnostics: emptyDiagnostics(),
    baselineDiagnostics: emptyDiagnostics()
  };
}

/** An LSP ledger report's error lines (lines lead with their severity); any other report whole. */
function errorLinesOf(report: string): string {
  const lines = report.split("\n");
  const severity = /^\s*(error|warning|information|info|hint)\b/i;
  if (!lines.some((line) => severity.test(line))) return report;
  return lines.filter((line) => /^\s*error\b/i.test(line)).join("\n");
}
