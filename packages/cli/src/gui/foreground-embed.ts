import type { GuiRuntimeContext } from "./gui-runtime-context.js";

export type ForegroundEmbed = (
  texts: string[],
  kind?: "query" | "document"
) => Promise<number[][] | null>;

const byContext = new WeakMap<GuiRuntimeContext, ForegroundEmbed>();

/**
 * The embed function of the work a user turn waits on (contrastive views, tool
 * rerank): prototypes are documents by kind but embed on the interactive lane,
 * ahead of knowledge and memory backfill. One function per runtime, because the
 * contrastive prototype cache is keyed by function identity — a new function per
 * chat would re-embed every prototype in each one.
 */
export function foregroundEmbedOf(ctx: GuiRuntimeContext): ForegroundEmbed {
  let embed = byContext.get(ctx);
  if (!embed) {
    embed = async (texts, kind) =>
      ctx.memoryService?.embeddings.embed(texts, kind ?? "document", { lane: "interactive" }) ??
      null;
    byContext.set(ctx, embed);
  }
  return embed;
}
