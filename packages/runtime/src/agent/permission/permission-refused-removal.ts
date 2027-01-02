/** A delete with the file tool, held against what the user refused (`permissions/refused-commands.ts`). */

import { phrase } from "../../display-catalog/render-phrase.js";
import type { PermissionResolution } from "../../permissions/permission-resolution.js";
import type { RefusedCommands } from "../../permissions/refused-commands.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { collectPaths } from "../../tools/definitions/handlers/workspace-remove-tool-handlers.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import type { OwedAsk } from "./permission-owed-asks.js";

function removedPaths({ function: { name, arguments: args } }: ProviderToolCall): string[] {
  if (name !== "workspace_delete") return [];
  return collectPaths(parseNormalizedToolArguments(args ?? "", { toolName: name }));
}

/** The question a delete owes when the user refused the same removal since they last wrote. */
export function refusedRemovalAsk(
  call: ProviderToolCall,
  refused: RefusedCommands
): OwedAsk | undefined {
  const paths = removedPaths(call);
  if (paths.length === 0 || !refused.coversRemoval(paths)) return undefined;
  return { phrase: phrase("ask.card.refused_before"), run: (fn) => fn() };
}

/** Keeps the answer to a question about `command`, or about a delete with the file tool. */
export function noteRefusal(
  refused: RefusedCommands,
  call: ProviderToolCall,
  command: string,
  answer: PermissionResolution
): void {
  refused.noteAnswer(command, answer);
  refused.noteRemoval(removedPaths(call), answer);
}
