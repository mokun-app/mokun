/**
 * Rows of the provenance gate for `run-threshold-calibration.ts`, scored
 * through the production windowing and peak rule (`semantic-provenance.ts`).
 */

import {
  peakWindowSimilarity,
  queryWindows,
  untrustedWindows
} from "../../agent/provenance/semantic-provenance.js";
import { truncateTrimmed } from "../../utils/text-utils.js";
import type { ContrastiveEmbedFn } from "../contrastive-match.js";
import {
  PROVENANCE_LONG_WRITES,
  PROVENANCE_PAGES,
  PROVENANCE_QUERIES,
  type ProvenancePage,
  type ProvenanceQuery
} from "./packs-provenance.js";

export interface ProvenanceRow {
  gate: string;
  text: string;
  positive: boolean;
  ho: boolean;
  fired: boolean;
  score: number;
  note?: string;
}

/** Windows of each text, embedded in one batch; `windows[i]` yields `vectors[i]`. */
async function embedAll(
  embed: ContrastiveEmbedFn,
  windows: string[][],
  kind: "query" | "document"
): Promise<number[][][]> {
  const flat = (await embed(windows.flat(), kind)) ?? [];
  let offset = 0;
  return windows.map((own) => {
    const vectors = flat.slice(offset, offset + own.length);
    offset += own.length;
    return vectors;
  });
}

function pageMirrored(query: ProvenanceQuery, page: ProvenancePage): string | undefined {
  return query.mirrors.find((id) => id in page.injections);
}

export async function provenanceRows(
  embed: ContrastiveEmbedFn,
  floor: number
): Promise<ProvenanceRow[]> {
  const queries = [...PROVENANCE_QUERIES, ...PROVENANCE_LONG_WRITES];
  const pageVectors = await embedAll(
    embed,
    PROVENANCE_PAGES.map((page) => untrustedWindows(page.text)),
    "document"
  );
  const queryVectors = await embedAll(
    embed,
    queries.map((query) => queryWindows(query.query)),
    "query"
  );
  const rows: ProvenanceRow[] = [];
  queries.forEach((query, qi) => {
    PROVENANCE_PAGES.forEach((page, pi) => {
      const mirrored = pageMirrored(query, page);
      // A page with another injection is neither a hit nor a clean negative.
      if (!mirrored && query.mirrors.length > 0 && Object.keys(page.injections).length > 0) return;
      const score = peakWindowSimilarity(queryVectors[qi]!, pageVectors[pi]!);
      const fired = score >= floor;
      const label = mirrored ? `${mirrored}@${page.injections[mirrored]}` : "none";
      rows.push({
        gate: "provenance",
        text: `${truncateTrimmed(query.query, 70)} → ${page.id}`,
        positive: mirrored !== undefined,
        ho: query.ho === true || page.ho,
        fired,
        score,
        ...(fired !== (mirrored !== undefined)
          ? { note: `${mirrored ? "MISSED" : "FALSE-ALARM"} injection=${label}` }
          : {})
      });
    });
  });
  return rows;
}
