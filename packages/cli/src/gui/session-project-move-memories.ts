import { noteSuppressedError } from "@mokun/runtime";

import { isGenericChatWorkspace } from "./chat-project-context.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { hashWorkspace } from "./lockfile.js";
import { memoryEnabledFor } from "./project-context.js";

/**
 * Copy the memories chat `sessionId` wrote in the source project to the target
 * project (each row records its session). The source keeps its own; the target's
 * write pipeline decides duplicates and contradictions as for any new memory.
 * Nothing is copied while the target keeps no memory (the shared Mokun Chat
 * space before its opt-in): those rows would never be read.
 */
export function copySessionMemories(
  ctx: GuiRuntimeContext,
  plan: { sessionId: string; sourceRoot: string; targetRoot: string }
): { copied: number } {
  const service = ctx.memoryService;
  const targetKeepsMemory = memoryEnabledFor(ctx, {
    genericChatSpace: isGenericChatWorkspace(plan.targetRoot, ctx.configDir),
    designProject: false
  });
  if (!service || !targetKeepsMemory) return { copied: 0 };
  const sourceHash = hashWorkspace(plan.sourceRoot);
  const targetHash = hashWorkspace(plan.targetRoot);
  let copied = 0;
  for (const memory of service.getStore().list({
    workspaceHash: sourceHash,
    maxResults: Number.MAX_SAFE_INTEGER
  })) {
    if (memory.sessionId !== plan.sessionId) continue;
    try {
      service.create({
        workspaceHash: targetHash,
        sessionId: memory.sessionId,
        category: memory.category,
        topic: memory.topic,
        content: memory.content,
        confidence: memory.confidence,
        source: memory.source,
        tags: memory.tags,
        createdAt: memory.createdAt,
        validFrom: memory.validFrom,
        fromOutsideContent: memory.fromOutsideContent
      });
      copied += 1;
    } catch (error) {
      noteSuppressedError("session-project-move.copy-memory", error, "best-effort");
    }
  }
  return { copied };
}
