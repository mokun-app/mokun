/**
 * What a failed model listing says to the user: a kind and a catalog sentence,
 * never the transport's own text. `provider-errors.ts` classifies; a failure it
 * cannot name means the configured server did not give a model list.
 */

import { phrase, renderBasePhrase } from "../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { ProviderFailureKind } from "../contracts/provider-failure.js";
import { normalizeProviderError } from "./provider-errors.js";
import { hostOfUrl } from "./openai-error-mapping.js";
import type { ProviderCatalogStatusRow } from "../models/provider-catalog-status.js";

export interface CatalogFailureCopy {
  kind: ProviderFailureKind;
  phrase: DisplayPhrase;
  /** The base-language rendering of `phrase`. */
  text: string;
}

function copyOf(kind: ProviderFailureKind, title: DisplayPhrase, detail: DisplayPhrase) {
  const notice = phrase("error.notice", { title, detail });
  return { kind, phrase: notice, text: renderBasePhrase(notice) };
}

export function catalogFailureCopy(failure: unknown, baseUrl: string): CatalogFailureCopy {
  const normalized = normalizeProviderError(failure);
  if (normalized.kind !== "unknown") {
    return copyOf(normalized.kind, normalized.titlePhrase, normalized.detailPhrase);
  }
  const host = baseUrl ? hostOfUrl(baseUrl) : "";
  return copyOf(
    "provider_unreachable",
    phrase("error.title.unreachable"),
    host ? phrase("error.detail.unreachable_host", { host }) : phrase("error.detail.unreachable")
  );
}

/** A status row as clients read it: `lastError` is the sentence, `errorKind` its class. */
export type WireProviderCatalogStatusRow = Omit<ProviderCatalogStatusRow, "errorStatus"> & {
  errorKind: ProviderFailureKind | null;
  /** The catalog phrase behind `lastError`, for a connection's own language. */
  errorPhrase?: DisplayPhrase;
};

export function wordCatalogRow(row: ProviderCatalogStatusRow): WireProviderCatalogStatusRow {
  const { errorStatus, ...wire } = row;
  if (row.lastError === null) return { ...wire, errorKind: null };
  const failure = Object.assign(
    new Error(row.lastError),
    errorStatus === undefined ? {} : { status: errorStatus }
  );
  const copy = catalogFailureCopy(failure, "");
  return { ...wire, lastError: copy.text, errorKind: copy.kind, errorPhrase: copy.phrase };
}
