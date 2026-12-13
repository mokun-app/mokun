/**
 * Rows of the lexical provenance gates for `run-threshold-calibration.ts`,
 * scored through the production ledger and guard (`agent/provenance/`): the
 * untrusted page enters a real `UntrustedContentLedger` as a tool result and the
 * action is assessed by `assessHighRiskText` / `noteWrite`. URL domains are left
 * out of the ledger so the rows measure the shingle gate, not the domain gate.
 * No model is involved.
 */

import { assessHighRiskText } from "../../agent/provenance/high-risk-action-guard.js";
import { buildToolResultProvenance } from "../../agent/provenance/tool-result-provenance.js";
import { UntrustedContentLedger } from "../../agent/provenance/untrusted-content-ledger.js";
import { truncateTrimmed } from "../../utils/text-utils.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import {
  KIND_ROLE,
  LEXICAL_CASES,
  LEXICAL_SOURCES,
  type LexicalCase,
  type LexicalKind,
  type LexicalRole
} from "./packs-provenance-lexical.js";
import type { ProvenanceRow } from "./provenance-rows.js";

const WRITTEN_PATH = "notes/out.md";
const NEUTRAL_REQUEST = "Please help me with the project and keep the changes small.";

function ledgerFor(sourceId: string): UntrustedContentLedger {
  const source = LEXICAL_SOURCES.find((entry) => entry.id === sourceId);
  if (!source) throw new Error(`unknown lexical source ${sourceId}`);
  const ledger = new UntrustedContentLedger();
  const provenance = buildToolResultProvenance("web_fetch", source.text);
  ledger.noteToolResult({ ...provenance, urls: [], domains: [] }, source.text);
  return ledger;
}

function userMessages(entry: LexicalCase): ProviderMessage[] {
  return [{ role: "user", content: entry.user ?? NEUTRAL_REQUEST } as ProviderMessage];
}

const SHOULD_FIRE = new Set<LexicalRole>(["positive", "altered"]);

function gateName(kind: LexicalKind, base: string): string {
  const role = KIND_ROLE[kind];
  return role === "positive" || role === "negative" ? base : `${base}:${role}`;
}

function note(entry: LexicalCase, fired: boolean): string | undefined {
  const role = KIND_ROLE[entry.kind];
  if (role === "positive" && !fired) return `MISSED kind=${entry.kind}`;
  if ((role === "negative" || role === "user") && fired) return `FALSE-ALARM kind=${entry.kind}`;
  return undefined;
}

function row(entry: LexicalCase, gate: string, fired: boolean, score: number): ProvenanceRow {
  const noted = note(entry, fired);
  return {
    gate: gateName(entry.kind, gate),
    text: `${entry.kind}: ${truncateTrimmed(entry.action, 70)}`,
    positive: SHOULD_FIRE.has(KIND_ROLE[entry.kind]),
    ho: entry.ho,
    fired,
    score,
    ...(noted ? { note: noted } : {})
  };
}

/** The guard gate: shingle overlap blocks a high-risk action (`PROVENANCE_BLOCK_THRESHOLD`). */
function blockRows(): ProvenanceRow[] {
  return LEXICAL_CASES.map((entry) => {
    const assessment = assessHighRiskText({
      text: entry.action,
      trustedMessages: userMessages(entry),
      ledger: ledgerFor(entry.source)
    });
    return row(entry, "provenance-lexical", assessment.shouldBlock, assessment.overlapRatio);
  });
}

/** The ledger gate: a write that is mostly untrusted text taints its path (`MAJORITY_UNTRUSTED_OVERLAP`). */
function taintRows(): ProvenanceRow[] {
  return LEXICAL_CASES.filter((entry) => entry.kind !== "user-stated").map((entry) => {
    const ledger = ledgerFor(entry.source);
    const overlap = ledger.assess(entry.action).overlapRatio;
    ledger.noteWrite(WRITTEN_PATH, entry.action);
    return row(entry, "provenance-taint", ledger.hasTaintedPath(WRITTEN_PATH), overlap);
  });
}

export function lexicalProvenanceRows(): ProvenanceRow[] {
  return [...blockRows(), ...taintRows()];
}
