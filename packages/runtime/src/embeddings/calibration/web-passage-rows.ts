/**
 * Rows of the web-passage gate for `run-threshold-calibration.ts`, scored through
 * the production selector (`tools/web-passage-select.ts`): a row fires when the
 * sentence that answers the goal reaches the model within the budget
 * (`web-passage@<budget>`), or, for report and FAQ pages, when its whole paragraph
 * does (`web-passage-context@<budget>`); with the embedding model the same grid and lead cases are scored on the
 * fused ranking (`web-passage-fused@<budget>`, `web-passage-fused-lead@<budget>`); a table row counts for `web-passage-header@<budget>`
 * only with its table's header lines next to it, and an answer in a page's first paragraph is
 * `web-passage-lead@<budget>`. Every case is measured at each budget in `PASSAGE_BUDGETS`.
 * The lexical gates need no model.
 */

import {
  selectGoalPassages,
  semanticPassageScores,
  type PassageEmbedder
} from "../../tools/web/web-passage-select.js";
import {
  PASSAGE_BUDGETS,
  PASSAGE_CASES,
  PASSAGE_LEAD_CASES,
  type PassageCase
} from "./packs-web-passages.js";
import type { ProvenanceRow } from "./provenance-rows.js";

function row(
  entry: PassageCase,
  gate: string,
  selected: string,
  ...wanted: string[]
): ProvenanceRow {
  const fired = wanted.every((text) => selected.includes(text));
  return {
    gate,
    text: `${entry.shape}/${entry.position}/${entry.style}: ${entry.id}`,
    positive: true,
    ho: entry.ho,
    fired,
    score: fired ? 1 : 0,
    ...(fired ? {} : { note: `MISSED ${entry.lang} ${entry.shape} ${entry.position}` })
  };
}

export function webPassageRows(): ProvenanceRow[] {
  const grid = PASSAGE_CASES.flatMap((entry) =>
    PASSAGE_BUDGETS.flatMap((budget) => {
      const selected = selectGoalPassages(entry.content, entry.goal, budget);
      return [
        row(entry, `web-passage@${budget}`, selected, entry.answer),
        ...(entry.context
          ? [row(entry, `web-passage-context@${budget}`, selected, entry.context)]
          : []),
        ...(entry.header
          ? [row(entry, `web-passage-header@${budget}`, selected, entry.header, entry.answer)]
          : [])
      ];
    })
  );
  const lead = PASSAGE_LEAD_CASES.flatMap((entry) =>
    PASSAGE_BUDGETS.map((budget) =>
      row(
        entry,
        `web-passage-lead@${budget}`,
        selectGoalPassages(entry.content, entry.goal, budget),
        entry.answer
      )
    )
  );
  return [...grid, ...lead];
}

/** Budgets of the fused-ranking gates; 8_000 is the web_fetch result cap on a large window. */
const FUSED_BUDGETS = [800, 1_500, 3_000, 4_500, 6_000, 8_000, 14_000];

/** The grid and lead cases scored on the lexical + embedding fusion, through the production selector. */
export async function webPassageFusedRows(embedder: PassageEmbedder): Promise<ProvenanceRow[]> {
  const rows: ProvenanceRow[] = [];
  for (const [cases, gate] of [
    [PASSAGE_CASES, "web-passage-fused"],
    [PASSAGE_LEAD_CASES, "web-passage-fused-lead"]
  ] as const) {
    for (const entry of cases) {
      const semantic = await semanticPassageScores(entry.content, entry.goal, embedder);
      for (const budget of FUSED_BUDGETS) {
        const selected = selectGoalPassages(entry.content, entry.goal, budget, semantic);
        rows.push(row(entry, `${gate}@${budget}`, selected, entry.answer));
      }
    }
  }
  return rows;
}
