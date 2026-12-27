/**
 * The model list of one provider: what the provider lists plus what is checked
 * (a checked model stays visible even when the provider no longer lists it),
 * checked ones first, narrowed by the "In chat menu" tab and the search. Pure.
 */

import type { ModelChoiceRef, ModelPauseReason } from "../../domain/unavailable-models.js";
import type { EnabledModel } from "./provider-settings-model.js";

/** More models than this and the list gets its filter tabs and search. @provenance design */
export const FILTER_THRESHOLD = 8;

export type ModelTab = "menu" | "all";

export interface ModelRowData {
  model: string;
  /** The checked entry (switch on); undefined while unchecked. */
  entry: EnabledModel | undefined;
  contextTokens: number | undefined;
  paused: ModelPauseReason | undefined;
  /** Chats run on this model. */
  live: boolean;
}

export interface ModelRowsInput {
  providerId: string;
  /** What the provider lists. */
  catalog: ReadonlyArray<string>;
  /** Every checked model (all providers). */
  checked: ReadonlyArray<EnabledModel>;
  /** The runtime's picker list, for each model's context window and paused state. */
  choices: ReadonlyArray<ModelChoiceRef> | null;
  live: { provider: string; model: string | null };
  /** What a checked model is paused for when the runtime's list does not say (older runtime). */
  fallbackPause?: ModelPauseReason | undefined;
  tab: ModelTab;
  query: string;
}

export interface ModelRows {
  rows: ModelRowData[];
  /** Models of the provider before any filter. */
  total: number;
  /** Checked models of the provider. */
  checkedCount: number;
  /** Checked models that cannot be chosen until the provider works again. */
  pausedCount: number;
  /** The tabs and the search are offered. */
  filterable: boolean;
}

function matches(row: ModelRowData, needle: string): boolean {
  if (needle.length === 0) return true;
  return (
    row.model.toLowerCase().includes(needle) ||
    (row.entry?.label?.toLowerCase().includes(needle) ?? false)
  );
}

export function buildModelRows(input: ModelRowsInput): ModelRows {
  const own = input.checked.filter((entry) => entry.provider === input.providerId);
  const choiceOf = (model: string): ModelChoiceRef | undefined =>
    input.choices?.find((choice) => choice.provider === input.providerId && choice.model === model);
  const listed = new Set(input.catalog);
  const order = [
    ...own.map((entry) => entry.model),
    ...input.catalog.filter((model) => !own.some((entry) => entry.model === model))
  ];
  const all: ModelRowData[] = [...new Set(order)].map((model) => {
    const entry = own.find((candidate) => candidate.model === model);
    return {
      model,
      entry,
      contextTokens: entry?.contextTokens ?? choiceOf(model)?.contextTokens,
      paused: entry ? (choiceOf(model)?.paused ?? input.fallbackPause) : undefined,
      live: input.live.provider === input.providerId && input.live.model === model
    };
  });
  const needle = input.query.trim().toLowerCase();
  // A short list has no tabs, so it cannot be narrowed to the checked models: all of it stays.
  const filterable = all.length > FILTER_THRESHOLD;
  const onlyChecked = filterable && input.tab === "menu";
  const shown = all.filter(
    (row) => (!onlyChecked || row.entry !== undefined) && matches(row, needle)
  );
  return {
    rows: shown,
    total: new Set([...listed, ...own.map((entry) => entry.model)]).size,
    checkedCount: own.length,
    pausedCount: all.filter((row) => row.paused !== undefined).length,
    filterable
  };
}

/** Which tab opens: the checked models when there are any, else everything the provider lists. */
export function initialModelTab(checkedCount: number): ModelTab {
  return checkedCount > 0 ? "menu" : "all";
}

/** The pause a provider's credential state puts on its checked models; none while it works. */
export function pauseForCredential(
  credential: "ok" | "missing" | "rejected" | "expired" | "notRequired"
): ModelPauseReason | undefined {
  if (credential === "missing") return "needsKey";
  if (credential === "rejected") return "keyRejected";
  if (credential === "expired") return "signInExpired";
  return undefined;
}
