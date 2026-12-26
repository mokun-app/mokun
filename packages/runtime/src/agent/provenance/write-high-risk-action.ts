/**
 * The write side of the high-risk action guard: every file or persisted tool
 * field one call writes, judged against untrusted content.
 */

import { normalizeWorkspaceRelPath } from "../../workspace/workspace-scan-utils.js";
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import { extractDirectTextWrites, isJudgedWrite, judgedWriteText } from "./direct-write-content.js";
import {
  assessWriteHighRiskText,
  isInstructionShapedPayload,
  trustedUserSignals,
  type HighRiskAssessment
} from "./high-risk-action-guard.js";
import { extractToolFieldSinkWrites } from "./persistent-instruction-sinks.js";
import { buildWriteSemanticOverlap, semanticOverlapForText } from "./semantic-provenance.js";
import type { LedgerScope, UntrustedContentLedger } from "./untrusted-content-ledger.js";

/**
 * What a plain file write is held against. A source the user allowed into a
 * file of this chat stops counting for further writes to that file, but not
 * where the text reads as an instruction: that is the write an injected page aims at.
 */
function writeLedgerScope(path: string, judged: string): LedgerScope {
  return isInstructionShapedPayload(judged)
    ? "all"
    : { approvedFor: normalizeWorkspaceRelPath(path) };
}

export interface WriteRiskAssessment {
  /** The written file, or the tool whose field persists the text. */
  path: string;
  content: string;
  /** The text the write introduces, as it was judged (`judgedWriteText`). */
  judged: string;
  /** A yes to this write's question may allow its sources for later writes to this file. */
  reusable: boolean;
  /** The text lands in a tool field that outlives the chat (`persistent-instruction-sinks.ts`). */
  standingInstruction: boolean;
  /** A later run loads the field as instructions: `update_project_instructions`, a skill. A saved memory is not. */
  loadedAsInstructions: boolean;
  /** The text goes out to a service (a pull request body) instead of staying in a file or memory. */
  publishes?: boolean;
  assessment: HighRiskAssessment;
}

/**
 * The texts a call's arguments put into ordinary files and persisted tool
 * fields, judged before it runs. A file that takes effect on its own is not
 * among them: whatever reaches it is judged on disk (`sink-guard.ts`).
 */
export function assessWriteHighRiskAction(input: {
  toolCall: ProviderToolCall;
  trustedMessages: ProviderMessage[];
  ledger: UntrustedContentLedger;
  /** Precomputed semantic overlap per judged write text (`buildPersistentWriteOverlap`). */
  semanticOverlapFor?: (content: string) => number | undefined;
}): WriteRiskAssessment[] {
  const namedHosts = trustedUserSignals(input.trustedMessages).domains;
  const files = extractDirectTextWrites(input.toolCall)
    .filter(isJudgedWrite)
    .map((write) => {
      const judged = judgedWriteText(write, namedHosts);
      const scope = writeLedgerScope(write.path, judged);
      return {
        path: write.path,
        content: write.content,
        judged,
        standingInstruction: false,
        loadedAsInstructions: false,
        scope,
        reusable: scope !== "all"
      };
    });
  // What leaves the machine or outlives the chat is held against everything.
  const everything: LedgerScope = "all";
  const fields = extractToolFieldSinkWrites(input.toolCall).map((write) => ({
    path: write.sink,
    content: write.content,
    judged: write.content,
    // Published text does not outlive the chat: it is judged by shape like any
    // other write, while memory / instruction / skill fields always ask.
    standingInstruction: !write.publishes,
    loadedAsInstructions: !write.publishes && !write.memory,
    scope: everything,
    reusable: false,
    ...(write.publishes ? { publishes: true } : {})
  }));
  return [...files, ...fields].map(({ scope, ...write }) => {
    const semanticOverlap = input.semanticOverlapFor?.(write.judged);
    return {
      ...write,
      assessment: assessWriteHighRiskText({
        text: write.judged,
        path: write.path,
        trustedMessages: input.trustedMessages,
        ledger: input.ledger,
        scope,
        standingInstruction: write.standingInstruction,
        loadedAsInstructions: write.loadedAsInstructions,
        ...(semanticOverlap !== undefined ? { semanticOverlap } : {})
      })
    };
  });
}

/**
 * Semantic overlap per written content for `assessWriteHighRiskAction`: file
 * writes (`buildWriteSemanticOverlap`) plus the declared tool fields, embedded
 * as one text so a call costs one embedding pass whatever it persists.
 */
export async function buildPersistentWriteOverlap(
  provider: EmbeddingProvider | undefined,
  ledger: UntrustedContentLedger,
  toolCall: ProviderToolCall,
  trustedMessages: ProviderMessage[]
): Promise<((content: string) => number | undefined) | undefined> {
  const files = await buildWriteSemanticOverlap(
    provider,
    ledger,
    toolCall,
    trustedUserSignals(trustedMessages).domains,
    writeLedgerScope
  );
  const contents = new Set(extractToolFieldSinkWrites(toolCall).map((write) => write.content));
  if (contents.size === 0) return files;
  const fields = await semanticOverlapForText(provider, ledger, [...contents].join("\n\n"));
  if (fields === undefined) return files;
  return (content) => files?.(content) ?? (contents.has(content) ? fields : undefined);
}
