/**
 * Two conversations writing one checkout at the same time. After a batch of
 * writes, a file that another chat of this checkout also wrote since this run
 * began is named once per file and chat, as a structured control: the model
 * re-reads it before building on it again and settles who edits it. The read
 * is the shared checkpoint store (`concurrentSiblingWrites`); nothing is
 * refused, and a lone chat never sees a note.
 */
import { concurrentSiblingWrites } from "../../../checkpoints/checkpoint-sibling-writes.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import type { WriteBatchSummary } from "./tool-call-post-effects-writes.js";

const SIBLING_WRITE_CONTROL_KEY = "sibling-writes";

export function applySiblingWriteNote(ctx: PostEffectContext, summary: WriteBatchSummary): void {
  const { workspaceRoot, sessionId } = ctx.loopCtx.workplanScope;
  const written = [...new Set(summary.successfulWrites.map((write) => write.path))];
  const fresh = concurrentSiblingWrites(workspaceRoot, sessionId, written).filter(
    (hit) => !ctx.loopCtx.notes.has(`sibling_write:${hit.path}\0${hit.sessionId}`)
  );
  if (fresh.length === 0) return;
  for (const hit of fresh) ctx.loopCtx.notes.mark(`sibling_write:${hit.path}\0${hit.sessionId}`);
  const named = fresh.map((hit) => `${hit.path} (session ${hit.sessionId})`).join(", ");
  ctx.sink.addStructuredControl(
    SIBLING_WRITE_CONTROL_KEY,
    {
      kind: "text",
      summary:
        `Another chat of this project wrote the same file while this run was going: ${named}. ` +
        "Read the file again before building on it, and settle with that chat who edits it."
    },
    { oneShot: true, ttlTurns: 2 }
  );
}
