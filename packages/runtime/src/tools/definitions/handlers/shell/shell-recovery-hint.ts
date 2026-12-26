import { buildSkillScriptPathRecoveryHint } from "../../../../skills/skill-build-recovery.js";
import {
  type SandboxHintContext,
  appendOsSandboxHint
} from "../../../shell/shell-result-interpretation.js";

export function appendSkillBuildRecoveryHint(
  output: string,
  command: string,
  exitCode: number,
  /** Spawn fact; an uncontained run has none and gets no hint. */
  sandboxFact?: SandboxHintContext
): string {
  // A skill's own recovery block is already in `output` verbatim; only Mokun's
  // path guidance is added.
  const script = buildSkillScriptPathRecoveryHint(command, exitCode, output);
  const base = script ? `${output.trimEnd()}\n\n${script}` : output;
  return appendOsSandboxHint(base, output, sandboxFact);
}
