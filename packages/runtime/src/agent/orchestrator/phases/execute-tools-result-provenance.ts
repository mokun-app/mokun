import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { sanitizeToolResultText } from "../../provenance/hidden-text-sanitizer.js";
import {
  comparedByMeaning,
  noteUntrustedEmbeddings
} from "../../provenance/semantic-provenance.js";
import { provenanceEmbeddingProvider } from "../../provenance/provenance-embedding-provider.js";
import {
  type ExecutedToolResultRow,
  type RawExecutedToolResultRow,
  type RecordToolResultsHost
} from "./execute-tools-record-types.js";

/**
 * Classify each result's provenance on the ledger (stripping hidden text from
 * untrusted output, defanging control markers in every output) and remember the
 * untrusted chunks semantically. Steer suffixes are appended after this.
 */
export function annotateResultProvenance(
  {
    untrustedContentLedger: ledger,
    workspaceRoot
  }: Pick<RecordToolResultsHost, "untrustedContentLedger" | "workspaceRoot">,
  regularCalls: readonly ProviderToolCall[],
  rawResults: readonly RawExecutedToolResultRow[]
): ExecutedToolResultRow[] {
  const results: ExecutedToolResultRow[] = rawResults.map((result) => {
    const toolCall = regularCalls.find((call) => call.id === result.id);
    const provenance = ledger.noteToolResultFlow(
      result.name,
      toolCall?.function.arguments ?? "{}",
      result.content,
      workspaceRoot
    );
    // Output of any origin reaches the model without control markers it could
    // mistake for the app; untrusted output also without characters its reader
    // cannot see (tag smuggling, bidi overrides, zero-width payloads).
    const modelContent = sanitizeToolResultText(result.modelContent, result.content, {
      stripHidden: provenance.provenanceClass === "untrusted_origin",
      // The harness's own answers stay as written.
      defang: result.harnessRefusal !== true && result.simulated !== true
    });
    return {
      ...result,
      ...(modelContent === result.modelContent ? {} : { modelContent }),
      provenance
    };
  });

  // The semantic companion to the shingle ledger: remember the untrusted chunks
  // so a later paraphrase/translation of an instruction in them is caught even
  // without shingle overlap. Started here, settled by the guard that reads it.
  // Only the text the model reads can be mirrored into an action; the raw
  // output behind it (a whole page beside its excerpt) costs embedding time
  // in proportion to its size and adds nothing the model saw.
  noteUntrustedEmbeddings(
    provenanceEmbeddingProvider(),
    ledger,
    results
      .filter((result) => comparedByMeaning(result.provenance))
      .map((result) => result.modelContent)
  );
  return results;
}
