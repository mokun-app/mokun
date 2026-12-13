/**
 * Post-effects for browser verify: install a dominant verify_thrash RecoveryMode on FIXATION / LOOP CAP.
 */

import path from "node:path";
import { buildVerifyThrashRecoveryMode } from "../behavioral-bug-policy.js";
import { isBehavioralDoneEvidenceSatisfied } from "../behavioral-verify-ladder.js";
import { shouldRecordBrowserVerifyAsEvidenceSkip } from "../../tools/browser-verify/verify-evidence.js";
import { type RecoveryModeState } from "./recovery-mode.js";
import { outcomeFromVerificationResult } from "../evidence/verification-evidence.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { recordVerifyPass } from "./verify-repeat-pre-guard.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** The page a verify result ran against (`html_path`); absent for a URL target. */
function verifiedHtmlPath(raw: string): string | undefined {
  try {
    const parsed = JSON.parse(raw) as { html_path?: unknown };
    return typeof parsed.html_path === "string" ? parsed.html_path : undefined;
  } catch (error) {
    noteSuppressedError("tool-call-post-effects-browser-verify.verifiedHtmlPath", error, "probe");
    return undefined;
  }
}

/**
 * A pass retires the thrash contract only for the page the contract is about:
 * another page going green says nothing about the one still failing. A contract
 * armed on a URL target (no page path) is retired only by a pass on a URL target.
 */
function passCoversThrashSubject(
  mode: RecoveryModeState,
  verifiedPath: string | undefined,
  workspaceRoot: string
): boolean {
  const resolve = (p: string): string => path.resolve(workspaceRoot, p);
  const subjects = (mode.subjectPaths ?? []).map(resolve);
  if (subjects.length === 0) return verifiedPath === undefined;
  return verifiedPath !== undefined && subjects.includes(resolve(verifiedPath));
}

export async function applyBrowserVerifyRecoveryEffects(ctx: PostEffectContext): Promise<void> {
  const { results, loopCtx, sink, workspaceRoot } = ctx;

  for (const res of results) {
    if (res.name !== "workspace_browser_verify" && res.name !== "behavioral_verify") {
      continue;
    }
    const raw = res.content;
    const call = ctx.regularCalls.find((tc) => tc.id === res.id);
    if (call && res.name === "workspace_browser_verify") recordVerifyPass(loopCtx, call, raw);

    // A passing verify of the contract's page retires it: the condition the mode
    // watched is satisfied, so the standing advisory must not ride the
    // remaining turns (one session served it 15 times after the problem was
    // gone). Infra skips and waivers parse as non-pass, so they never clear.
    const htmlPath = verifiedHtmlPath(raw);
    if (
      loopCtx.activeRecoveryMode?.kind === "verify_thrash" &&
      outcomeFromVerificationResult(raw).outcome === "pass" &&
      passCoversThrashSubject(loopCtx.activeRecoveryMode, htmlPath, workspaceRoot)
    ) {
      loopCtx.clearRecoveryMode();
      sink.retireRunControl?.("verify-thrash");
    }

    if (!shouldRecordBrowserVerifyAsEvidenceSkip(raw)) continue;

    const subjects = [...loopCtx.filesModifiedThisSession.keys()];
    const webSubjects = subjects.filter((p) =>
      /\.(?:html?|css|scss|sass|less|[cm]?[jt]sx?)$/i.test(p.replace(/\\/g, "/"))
    );
    const ladderSatisfied =
      subjects.length > 0
        ? await isBehavioralDoneEvidenceSatisfied({
            ledger: loopCtx.evidenceLedger,
            workspaceRoot,
            subjects,
            ...(webSubjects.length > 0 ? { webSubjects } : {})
          })
        : false;

    const mode = buildVerifyThrashRecoveryMode({
      ladderSatisfied,
      ...(htmlPath ? { htmlPath } : {})
    });
    loopCtx.armRecoveryMode(mode);
    const evidence =
      "FIXATION / VERIFY LOOP CAP — stop identical verify thrash; Done uses smoke + waiver ladder when applicable";
    sink.addStructuredControl("verify-thrash", {
      kind: "recovery-mode",
      mode,
      evidence
    });
  }
}
