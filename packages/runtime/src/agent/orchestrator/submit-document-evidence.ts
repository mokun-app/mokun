import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { FILE_WRITE_TOOLS, resolveObservedWritePaths } from "../../tools/tool-effects.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { buildEvidencePassages, type EvidencePassages } from "../evidence/numeric-derivation.js";
import { evidenceValues, textOf } from "../evidence/numeric-claims.js";

/** Tools whose results are local-document evidence. */
export const DOCUMENT_EVIDENCE_TOOLS = new Set([
  "workspace_read",
  "workspace_search",
  "search_project_knowledge",
  "workspace_navigate",
  "run_analysis"
]);

/** One file however a call names it: `./a.html`, `artifacts/a.html` and `a.html` under it. */
function sameFile(a: string, b: string): boolean {
  const left = a.replace(/^\.\//, "");
  const right = b.replace(/^\.\//, "");
  return left === right || left.endsWith(`/${right}`) || right.endsWith(`/${left}`);
}

/**
 * A read whose every target is a file this request wrote reads the model's own
 * output: the figures in it are the deliverable's, not the user's documents.
 * A read without a named target (a folder-wide search) reads the user's files.
 */
function readsOnlyOwnOutput(argumentsJson: string, written: readonly string[]): boolean {
  if (written.length === 0) return false;
  let args: unknown;
  try {
    args = JSON.parse(argumentsJson);
  } catch (error) {
    noteSuppressedError("submit-document-evidence.readsOnlyOwnOutput", error, "probe");
    return false;
  }
  const record = isRecord(args) ? args : {};
  const paths: unknown[] = Array.isArray(record.paths) ? (record.paths as unknown[]) : [];
  const targets = [record.path, ...paths].filter(
    (target): target is string => typeof target === "string" && target.trim() !== ""
  );
  return (
    targets.length > 0 && targets.every((target) => written.some((file) => sameFile(target, file)))
  );
}

export interface SubmitDocumentEvidence {
  /** Document tools ran this submit. */
  documentToolsRan: boolean;
  /** Numeric values seen in ANY tool result of the conversation or written by the user (their own figures). */
  values: Set<string>;
  /** Tool-result figures by line, for one-step derivations (`numeric-derivation.ts`). */
  passages?: EvidencePassages;
  /** The conversation carries an image: figures read from it cannot be checked here. */
  imageAttached?: boolean;
}

/**
 * Evidence of the conversation: every tool result still in history (an earlier
 * turn's read stays citable in a follow-up comparison) plus what the user wrote
 * (figures the user gives are the user's material — a dashboard built from deals
 * listed in the prompt is not invented). Whether documents were read and written
 * paths stay per submit (after the last user message).
 */
export function collectSubmitDocumentEvidence(
  history: readonly ProviderMessage[]
): SubmitDocumentEvidence {
  let start = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i]!.role === "user") {
      start = i + 1;
      break;
    }
  }
  const toolNames = new Map<string, string>();
  const texts: string[] = [];
  const argumentTexts: string[] = [];
  const userTexts = history.filter((message) => message.role === "user").map(textOf);
  let documentToolsRan = false;
  const callArguments = new Map<string, string>();
  const written: string[] = [];
  for (let index = 0; index < history.length; index++) {
    const message = history[index]!;
    const inSubmit = index >= start;
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        toolNames.set(call.id, call.function.name);
        callArguments.set(call.id, call.function.arguments);
        // Figures the model itself passed to a tool (a constant in a script it ran)
        // are its input; what it wrote INTO a file is the deliverable under check.
        if (!FILE_WRITE_TOOLS.has(call.function.name)) argumentTexts.push(call.function.arguments);
      }
      continue;
    }
    if (message.role !== "tool") continue;
    if (typeof message.content === "string") texts.push(message.content);
    if (!inSubmit) continue;
    const name = message.tool_call_id ? toolNames.get(message.tool_call_id) : undefined;
    const argumentsJson = (message.tool_call_id && callArguments.get(message.tool_call_id)) || "";
    if (name && FILE_WRITE_TOOLS.has(name)) {
      const content = typeof message.content === "string" ? message.content : "";
      written.push(
        ...resolveObservedWritePaths({ toolName: name, argumentsJson, resultContent: content })
      );
    }
    if (name && DOCUMENT_EVIDENCE_TOOLS.has(name) && !readsOnlyOwnOutput(argumentsJson, written)) {
      documentToolsRan = true;
    }
  }
  return {
    documentToolsRan,
    values: evidenceValues([...userTexts, ...texts, ...argumentTexts]),
    passages: buildEvidencePassages(texts),
    imageAttached: history.some(
      (message) =>
        message.role === "user" &&
        Array.isArray(message.content) &&
        message.content.some((part) => part.type === "image_url")
    )
  };
}
