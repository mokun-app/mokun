import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import {
  STEP_DESCRIPTION_KEY,
  STEP_DESCRIPTION_PARAM
} from "../../tools/definitions/step-description-param.js";
import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import { peekClosedJsonStringField } from "./tool-arg-extract.js";

/**
 * Longest step description the rail shows, in Latin-character equivalents: one line of a step row.
 * @provenance design
 */
const STEP_DESCRIPTION_MAX = 80;

let describedTools: ReadonlySet<string> | undefined;

/** The builtin tools whose schema declares {@link STEP_DESCRIPTION_PARAM}. */
export function stepDescriptionTools(): ReadonlySet<string> {
  describedTools ??= new Set(
    BUILTIN_TOOLS.filter((tool) => {
      const properties = (tool.function.parameters as { properties?: Record<string, unknown> })
        .properties;
      return properties?.[STEP_DESCRIPTION_KEY] === STEP_DESCRIPTION_PARAM;
    }).map((tool) => tool.function.name)
  );
  return describedTools;
}

/**
 * The model's description of a step (`STEP_DESCRIPTION_PARAM`) as one display line, or undefined when
 * the tool does not declare one or the call left it out. While the arguments still stream, a closed
 * value is read from the partial JSON.
 */
export function resolveStepDescription(
  toolName: string,
  args: Record<string, unknown>,
  argsPreview?: string
): string | undefined {
  if (!stepDescriptionTools().has(toolName.toLowerCase())) return undefined;
  const raw = args[STEP_DESCRIPTION_KEY];
  const value =
    typeof raw === "string"
      ? raw
      : argsPreview
        ? peekClosedJsonStringField(argsPreview, STEP_DESCRIPTION_KEY)
        : undefined;
  const line = value?.replace(/\s+/gu, " ").trim();
  if (!line) return undefined;
  const cut = latinEquivalentCutIndex(line, STEP_DESCRIPTION_MAX);
  return cut < line.length ? `${line.slice(0, cut).trimEnd()}…` : line;
}
