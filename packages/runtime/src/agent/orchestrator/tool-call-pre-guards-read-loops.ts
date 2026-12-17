/**
 * Read/browse loop pre-guard — post-edit re-read.
 * Includes shell file-dump substitutes so `cat`/`git show` cannot bypass the
 * same class of steers that apply to `workspace_read`.
 *
 * The guard is a fail-open heuristic interception (guard-registry): it steers
 * and arm RecoveryMode only after the verdict acted; they never drop calls
 * themselves — a blocked verdict is removed by the pre-guard spine. Arming,
 * controls and notes are spine `commit`s scoped to the calls that survive, so a
 * batch a later guard rejected leaves no contract behind.
 */

import { resolveHarnessBudgetLimit } from "../harness-strictness.js";
import { looksLikeShellFileReadCommand } from "../../tools/shell-file-read-policy.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import { shellCommandMentionsPath } from "./discovery-craft-policy.js";
import {
  refusalFromMode,
  resolveModifiedReadAgainstVerification,
  verificationBlockedCoversPaths
} from "./recovery-mode.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { readTargetPaths } from "./tool-call-parsing.js";
import { guardActs, type GuardExecutionState } from "./tool-call-pre-guards-types.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

function modifiedReadLoopThreshold(loopCtx: LoopTurnContext): number {
  return resolveHarnessBudgetLimit({
    kind: "modified_read_loop",
    servingClass: loopCtx.taskHarness.servingClass,
    goal: loopCtx.runGoal
  });
}

function shellCommandFromCall(argumentsJson: string): string {
  const args = parseNormalizedToolArguments(argumentsJson);
  return typeof args.command === "string" ? args.command : "";
}

/** Window fingerprint for a read — same shape the post-effects thrash ledger uses. */
function readWindowFingerprint(args: Record<string, unknown>): string {
  const offset = args.offset ?? null;
  const anchor_line = args.anchor_line ?? null;
  const limit = args.limit ?? null;
  const mode = args.mode ?? null;
  if (offset === null && anchor_line === null && limit === null && mode === null) return "full";
  return JSON.stringify({ offset, anchor_line, limit, mode });
}

/**
 * One-voice logic shared by the workspace_read and shell-dump branches of the
 * modified-read loop: a read of a file the model wrote this session only counts
 * toward the thrash threshold when it re-reads a window whose bytes were ALREADY
 * returned this session (`loopCtx.pathReadWindows`). Reading a new window (new
 * lines) of your own file to inspect a fix resets the counter — it is valuable,
 * never thrash. The same ledger drives the post-effects read-thrash counter.
 */
/**
 * Charge one modified-path read against the thrash ledger and return whether it
 * was redundant. The undo restores the ledger exactly; the step hands it to the
 * spine so a read a later guard dropped never counts as a re-read (it returned
 * no bytes, so its window was not "already seen").
 */
function chargeModifiedRead(
  loopCtx: LoopTurnContext,
  p: string,
  fingerprint: string
): { count: number; undo: () => void } {
  const windows = loopCtx.pathReadWindows.get(p) ?? new Set<string>();
  const hadWindows = loopCtx.pathReadWindows.has(p);
  const redundant = windows.has(fingerprint);
  const hadCount = loopCtx.modifiedPathReadCounts.has(p);
  const previousCount = loopCtx.modifiedPathReadCounts.get(p) ?? 0;
  windows.add(fingerprint);
  loopCtx.pathReadWindows.set(p, windows);
  // Re-run of the same window advances the counter; a new window resets it.
  const count = redundant ? previousCount + 1 : 1;
  loopCtx.modifiedPathReadCounts.set(p, count);
  return {
    count,
    undo: () => {
      if (!redundant) {
        windows.delete(fingerprint);
        if (!hadWindows && windows.size === 0) loopCtx.pathReadWindows.delete(p);
      }
      if (hadCount) loopCtx.modifiedPathReadCounts.set(p, previousCount);
      else loopCtx.modifiedPathReadCounts.delete(p);
    }
  };
}

export function modifiedReadLoopStep(state: GuardExecutionState): void {
  const { loopCtx, preferredEditFormat, sink } = state.options;
  const modifiedReads: Array<{ callId: string; path: string }> = [];
  const acted: Array<{ callId: string; path: string }> = [];
  const charges: Array<{ callId: string; undo: () => void }> = [];
  const threshold = modifiedReadLoopThreshold(loopCtx);
  const steer = (tc: ProviderToolCall, p: string, remedy: string): void => {
    const paths = [...acted.map((entry) => entry.path), p];
    const mode = resolveModifiedReadAgainstVerification({
      active: loopCtx.activeRecoveryMode,
      paths,
      format: preferredEditFormat
    }).mode;
    if (
      guardActs(state, tc, refusalFromMode(mode), {
        guardId: "modified_read_loop",
        subject: p,
        mode,
        remedy: { description: remedy, verifiable: () => true }
      })
    ) {
      acted.push({ callId: tc.id, path: p });
    }
  };
  for (const tc of state.regularCalls) {
    if (tc.function.name === "workspace_read") {
      const args = parseNormalizedToolArguments(tc.function.arguments, {
        toolName: tc.function.name
      });
      const intent = typeof args.intent === "string" ? args.intent.trim().toLowerCase() : undefined;
      let overThreshold: string | undefined;
      for (const p of readTargetPaths(tc.function.name, tc.function.arguments)) {
        if (!loopCtx.filesModifiedThisSession.has(p) || intent === "verify") continue;
        const armed = loopCtx.activeRecoveryMode;
        if (
          (armed?.kind === "write_recovery" || armed?.kind === "precision_edit") &&
          armed.subjectPaths?.includes(p)
        ) {
          continue;
        }
        modifiedReads.push({ callId: tc.id, path: p });
        const charge = chargeModifiedRead(loopCtx, p, readWindowFingerprint(args));
        charges.push({ callId: tc.id, undo: charge.undo });
        if (charge.count > threshold) overThreshold ??= p;
      }
      if (overThreshold) {
        steer(
          tc,
          overThreshold,
          "repair the already-modified file or verify it instead of re-reading"
        );
      }
      continue;
    }

    if (tc.function.name !== "shell_exec" && tc.function.name !== "shell_start") continue;
    const command = shellCommandFromCall(tc.function.arguments);
    // This guard owns file-dump reads only. Targeted verification (a test
    // runner, typecheck or build naming the file) is exactly what
    // `verification_blocked` prescribes and is never steered against here.
    if (!command || !looksLikeShellFileReadCommand(command)) continue;
    const verifyMode = loopCtx.activeRecoveryMode;
    if (verifyMode?.kind === "verification_blocked") {
      const dumped = [...loopCtx.filesModifiedThisSession.keys()].find(
        (p) =>
          verificationBlockedCoversPaths(verifyMode, [p]) && shellCommandMentionsPath(command, p)
      );
      if (dumped) {
        modifiedReads.push({ callId: tc.id, path: dumped });
        steer(tc, dumped, "repair the file that failed the check instead of dumping it again");
        continue;
      }
    }
    for (const p of loopCtx.filesModifiedThisSession.keys()) {
      if (!shellCommandMentionsPath(command, p)) continue;
      modifiedReads.push({ callId: tc.id, path: p });
      // A shell dump is whole-file: it re-reads only if the file was already
      // seen in full this session; windowed workspace_reads never make it one.
      const charge = chargeModifiedRead(loopCtx, p, "shell-dump");
      charges.push({ callId: tc.id, undo: charge.undo });
      if (charge.count > threshold) {
        steer(tc, p, "repair the already-modified file or verify it instead of shell-dumping it");
      }
      break;
    }
  }
  if (charges.length > 0) {
    state.onSettle((survivors) => {
      const ran = new Set(survivors.map((tc) => tc.id));
      // Undo newest-first so repeated charges on one path unwind in order.
      for (const charge of [...charges].reverse()) {
        if (!ran.has(charge.callId)) charge.undo();
      }
    });
  }
  if (modifiedReads.length === 0) return;
  state.commit((survivors) => {
    const ran = new Set(survivors.map((tc) => tc.id));
    const actedPaths = [...new Set(acted.filter((e) => ran.has(e.callId)).map((e) => e.path))];
    if (actedPaths.length > 0) {
      // Arm only after the verdict acted — steer or block — never on detection.
      const resolved = resolveModifiedReadAgainstVerification({
        active: loopCtx.activeRecoveryMode,
        paths: actedPaths,
        format: preferredEditFormat
      });
      if (resolved.arm) {
        loopCtx.armRecoveryMode(resolved.mode);
        sink.addStructuredControl("modified-read-recovery", {
          kind: "recovery-mode",
          mode: resolved.mode
        });
      }
    }
  });
}
