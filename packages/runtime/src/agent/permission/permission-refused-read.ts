/**
 * What a refused outside read closes: any command that names the place for the rest of the chat, and
 * a question by any other tool until the user writes again (`permissions/refused-reads.ts`).
 */

import type { RefusedReads } from "../../permissions/refused-reads.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { closedReadNamedBy } from "../../sandbox/closed-reads.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import type { PathBoundaryVerdict } from "../policy/path-boundary-policy.js";
import { refusedReadRefusal } from "../policy/path-boundary-read.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import { SHELL_WRITE_TOOLS } from "../../tools/tool-effects.js";

/** The refused place a shell command names, short of what is open again. */
function placeNamedByCommand(
  refused: RefusedReads,
  toolCall: ProviderToolCall,
  openRoots: readonly string[]
): string | undefined {
  const { name, arguments: json } = toolCall.function;
  if (!SHELL_WRITE_TOOLS.has(name)) return undefined;
  const { command } = parseNormalizedToolArguments(json ?? "", { toolName: name });
  if (typeof command !== "string") return undefined;
  return closedReadNamedBy(command, refused.current(), [...openRoots]);
}

export function refusedReadDenial(
  refused: RefusedReads,
  toolCall: ProviderToolCall,
  boundary: PathBoundaryVerdict | undefined,
  openRoots: readonly string[]
): { reason: string; answer: string } | undefined {
  const target =
    placeNamedByCommand(refused, toolCall, openRoots) ??
    (boundary?.decision === "ask" && boundary.readPaths
      ? refused.justRefusedFor(boundary.readPaths)
      : undefined);
  if (!target) return undefined;
  const answer = renderBlockedRefusal(refusedReadRefusal(toolCall.function.name, target));
  return { reason: "refused_read", answer };
}
