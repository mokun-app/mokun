/**
 * Edit-recovery cluster of applyRegularToolPostEffects: track precision-edit
 * failures, escalate match_miss streaks, and detect read-before-write anchor-recovery
 * guard failure.
 */

import { parseToolDiagnosticEnvelope } from "../tool-diagnostic-envelope.js";
import { isMatchingRecoveryPath, normalizeRecoveryPath } from "./anchor-recovery-policy.js";
import {
  buildMatchMissStreakRecoveryMode,
  buildPrecisionEditRecoveryMode,
  buildWriteRecoveryMode
} from "./recovery-mode.js";
import {
  detectPrecisionEditFailure,
  recordMatchMissFailure,
  recordPrecisionEditFailure,
  getMatchMissAnchor,
  type MatchMissAnchor
} from "./edit-recovery-policy.js";
import { parseToolPath, parseWriteToolPaths } from "./tool-call-parsing.js";
import { isToolError } from "./tool-executor.js";
import {
  isAnchorRecoveryGuardFailure,
  type PostEffectContext,
  WRITE_TOOLS
} from "./tool-call-post-effects-context.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

function matchMissAnchorFromResult(content: string): MatchMissAnchor | undefined {
  const diagnostic = parseToolDiagnosticEnvelope(content);
  if (diagnostic?.class === "match_miss") {
    const evidence = diagnostic.evidence ?? {};
    const suggested =
      typeof evidence.suggested_old_string === "string" ? evidence.suggested_old_string : undefined;
    const preview = typeof evidence.preview === "string" ? evidence.preview : undefined;
    return {
      nextAction: diagnostic.nextAction,
      ...(suggested ? { suggestedOldString: suggested } : {}),
      ...(preview ? { preview } : {})
    };
  }
  return undefined;
}

function isMatchMissFailure(content: string): boolean {
  const diagnostic = parseToolDiagnosticEnvelope(content);
  return diagnostic?.class === "match_miss";
}

/**
 * Record precision-edit failures, escalate the enforced recovery ladder, detect
 * anchor-recovery guard failures on writes.
 */
export async function applyEditFailureTracking(ctx: PostEffectContext): Promise<void> {
  const { regularCalls, results, loopCtx, role, resolveModelProfile, sink } = ctx;
  const recovery = loopCtx.editRecovery;
  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    if (!res || !detectPrecisionEditFailure(tc.function.name, res.content)) continue;
    const failedPath =
      parseWriteToolPaths(tc.function.name, tc.function.arguments)[0] ??
      parseToolPath(tc.function.arguments);
    // A call that names no file never reached an edit: the tool's own error
    // (`missingTargetError`) is the whole remedy, and a precision-edit voice
    // pointing at another tool would answer a failure that did not happen.
    if (!failedPath) continue;
    const failCount = recordPrecisionEditFailure(recovery, tc.function.name, failedPath);
    const announceKey = normalizeRecoveryPath(failedPath) || tc.function.name;

    if (tc.function.name === "workspace_replace") {
      if (isMatchMissFailure(res.content)) {
        const streak = recordMatchMissFailure(
          recovery,
          failedPath,
          matchMissAnchorFromResult(res.content)
        );
        if (streak >= 2) {
          const anchor = getMatchMissAnchor(recovery, failedPath);
          const mode = buildMatchMissStreakRecoveryMode(failedPath, {
            hasSuggestedOldString: Boolean(anchor?.suggestedOldString || anchor?.preview)
          });
          loopCtx.armRecoveryMode(mode);
          sink.addStructuredControl("match-miss-streak", {
            kind: "recovery-mode",
            mode,
            evidence: `\`${failedPath ?? "file"}\` match_miss streak=${streak}`
          });
          // One event, one voice: the miss-streak mode already names the exact
          // repair (suggested_old_string), so the generic precision fallback
          // stays silent for this path instead of demanding another lane.
          recovery.fallbackAnnouncedPaths.add(announceKey);
          continue;
        }
      }
    }

    if (failCount >= 2 && !recovery.fallbackAnnouncedPaths.has(announceKey)) {
      recovery.fallbackAnnouncedPaths.add(announceKey);
      const profile = await resolveModelProfile(role);
      const mode = buildPrecisionEditRecoveryMode(failedPath, profile.preferredEditFormat);
      loopCtx.armRecoveryMode(mode);
      sink.addStructuredControl("precision-edit-recovery", {
        kind: "recovery-mode",
        mode,
        evidence: `${tc.function.name} failed ${failCount}× on \`${failedPath ?? "file"}\``
      });
    }

    // No escalation to whole-file rewrites: disabling precision edits would send
    // the model into a chunked overwrite that leaves half a file when the run
    // stops. The diagnostics above keep pointing at the exact old_string.
  }

  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    if (!res || !isToolError(res.content)) continue;
    if (!WRITE_TOOLS.has(tc.function.name)) continue;
    if (!isAnchorRecoveryGuardFailure(res.content)) continue;
    const failedPath =
      parseWriteToolPaths(tc.function.name, tc.function.arguments)[0] ??
      parseToolPath(tc.function.arguments);
    loopCtx.qaGateState.anchorRecoveryRequired = true;
    const normalizedFailedPath = normalizeRecoveryPath(failedPath);
    if (normalizedFailedPath) loopCtx.qaGateState.anchorRecoveryPath = normalizedFailedPath;
    const { preferredEditFormat } = await resolveModelProfile(role);
    const mode = buildWriteRecoveryMode(
      loopCtx.qaGateState.anchorRecoveryPath,
      preferredEditFormat
    );
    loopCtx.armRecoveryMode(mode);
    sink.addStructuredControl(
      "write-recovery",
      {
        kind: "recovery-mode",
        mode
      },
      { isResolved: (ctx) => !ctx.anchorRecoveryRequired }
    );
  }
}

/**
 * Watch `workspace_read` calls: a read of the guarded path resolves the
 * stale-write obligation (the model has seen the current bytes, so declining
 * the edit is as valid as re-applying it), nudge when the same read window is
 * repeated or the same path is thrashed without a write, and track full reads
 * of spec Markdown for the greenfield-task detector.
 */

export function trackWorkspaceReadEffects(ctx: PostEffectContext): void {
  const { regularCalls, results, loopCtx, sink } = ctx;

  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    if (tc.function.name !== "workspace_read" || !res || isToolError(res.content, tc.function.name))
      continue;
    if (
      loopCtx.qaGateState.anchorRecoveryRequired &&
      isMatchingRecoveryPath(
        parseToolPath(tc.function.arguments),
        loopCtx.qaGateState.anchorRecoveryPath
      )
    ) {
      loopCtx.qaGateState.anchorRecoveryRequired = false;
      delete loopCtx.qaGateState.anchorRecoveryPath;
      if (loopCtx.activeRecoveryMode?.kind === "write_recovery") {
        loopCtx.clearRecoveryMode();
      }
      sink.retireRunControl?.("write-recovery");
    }
    const p = parseToolPath(tc.function.arguments);
    if (p) {
      const args = parseNormalizedToolArguments(tc.function.arguments, {
        toolName: "workspace_read"
      }) as {
        offset?: unknown;
        anchor_line?: unknown;
        limit?: unknown;
        mode?: unknown;
      };
      const fingerprint = JSON.stringify({
        offset: args.offset ?? null,
        anchor_line: args.anchor_line ?? null,
        limit: args.limit ?? null,
        mode: args.mode ?? null
      });
      const prev = loopCtx.lastReadWindowFingerprint.get(p);
      if (prev === fingerprint) {
        loopCtx.identicalReadWindowStreak.set(
          p,
          (loopCtx.identicalReadWindowStreak.get(p) ?? 1) + 1
        );
      } else {
        loopCtx.lastReadWindowFingerprint.set(p, fingerprint);
        loopCtx.identicalReadWindowStreak.set(p, 1);
      }

      // Outcome-based thrash: count only RE-READS of a window whose bytes the
      // model already received this session. A distinct window (new lines)
      // records the fingerprint but never increments, so progressive
      // page-through of a large file is not punished — only re-reading the
      // exact same lines is.
      let readWindows = loopCtx.pathReadWindows.get(p);
      if (!readWindows) {
        readWindows = new Set<string>();
        loopCtx.pathReadWindows.set(p, readWindows);
      }
      const isRedundantRead = readWindows.has(fingerprint);
      readWindows.add(fingerprint);
      if (isRedundantRead) {
        const pathReads = (loopCtx.pathReadCountSinceWrite.get(p) ?? 0) + 1;
        loopCtx.pathReadCountSinceWrite.set(p, pathReads);
      }
    }
  }
}
