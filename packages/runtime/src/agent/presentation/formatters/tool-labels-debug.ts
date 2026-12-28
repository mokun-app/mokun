import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { debugActionOf, debugProgramLabel } from "../../../tools/debug-call.js";

/** What a `debug_program` step does, or undefined for any other tool. */
export function debugLabelPhrase(
  toolName: string,
  args: Record<string, unknown>
): DisplayPhrase | undefined {
  if (toolName !== "debug_program") return undefined;
  switch (debugActionOf(args)) {
    case "launch": {
      const program = debugProgramLabel(args);
      return program ? phrase("label.debug_launch", { program }) : phrase("label.debugging");
    }
    case "breakpoints":
      return phrase("label.debug_breakpoints");
    case "variables":
    case "evaluate":
      return phrase("label.debug_values");
    case "stop":
      return phrase("label.debug_stop");
    default:
      return phrase("label.debugging");
  }
}
