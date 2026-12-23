/** The words and steps of the page that customizes a local model. Swift twin: `LocalModelSetupText.swift`. */

import type { LocalModelSetup, LocalVersionRow } from "@mokun/runtime/ipc/browser";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import {
  diskSize,
  memoryShare,
  memorySize,
  pagesOf,
  qualityText,
  stepOf
} from "./local-model-text.js";

type Need = NonNullable<LocalModelSetup["need"]>;

// ── Memory ──────────────────────────────────────────────────────────────────

export const neededMiB = (need: Need): number =>
  need.modelMiB + need.tableMiB + need.conversationMiB;

/** More than a model may take here. */
export const overMiB = (need: Need | undefined): number =>
  need ? Math.max(0, neededMiB(need) - need.budgetMiB) : 0;

/** "38 GB of 64 GB", or what is missing. */
export function neededText(need: Need, totalMiB: number): string {
  const over = overMiB(need);
  return over > 0
    ? uiText("localModels.customize.tooMuch", {
        needed: memorySize(neededMiB(need)),
        over: memorySize(over)
      })
    : memoryShare(neededMiB(need), totalMiB);
}

// ── Conversation length ─────────────────────────────────────────────────────

/** "131k", "1M" */
export function shortTokens(tokens: number): string {
  return tokens >= 1_000_000
    ? `${Math.floor(tokens / 1_000_000)}M`
    : `${Math.floor(tokens / 1000)}k`;
}

/** "About 200 pages, 131k tokens" */
export function lengthText(tokens: number): string {
  return uiText("localModels.customize.lengthValue", {
    pages: pagesOf(tokens),
    tokens: shortTokens(tokens)
  });
}

/** Lengths are whole multiples of this. @provenance design */
const LENGTH_STEP_TOKENS = 4096;
/** Stops between a length and its double. @provenance design */
const STOPS_PER_DOUBLING = 8;

const ascending = (values: Iterable<number>): number[] =>
  [...new Set(values)].sort((a, b) => a - b);

/** The lengths to choose from: every doubling takes about the same way, so short ones are as easy to hit as long ones. */
export function lengthSteps(
  { shortestTokens, trainedTokens }: Pick<LocalModelSetup, "shortestTokens" | "trainedTokens">,
  current: number
): number[] {
  const steps = [shortestTokens, trainedTokens, current];
  const stops = Math.log2(trainedTokens / shortestTokens) * STOPS_PER_DOUBLING;
  for (let stop = 1; stop < stops; stop += 1) {
    const tokens = shortestTokens * 2 ** (stop / STOPS_PER_DOUBLING);
    steps.push(Math.round(tokens / LENGTH_STEP_TOKENS) * LENGTH_STEP_TOKENS);
  }
  return ascending(steps).filter((tokens) => tokens >= shortestTokens && tokens <= trainedTokens);
}

// ── Choices ─────────────────────────────────────────────────────────────────

/** Minutes after which an unused model may leave the memory; 0 = never. */
export function idleSteps({ choices, automatic }: LocalModelSetup): number[] {
  const chosen = choices.idleMinutes ?? automatic.idleMinutes;
  const steps = ascending([5, 10, 60, 240, automatic.idleMinutes, chosen]);
  return [...steps.filter((minutes) => minutes > 0), 0];
}

export function idleText(minutes: number): string {
  if (minutes === 0) return uiText("localModels.customize.never");
  return minutes >= 60 && minutes % 60 === 0
    ? uiText("localModels.customize.afterHours", { hours: minutes / 60 })
    : uiText("localModels.customize.afterMinutes", { minutes });
}

export function temperatureSteps(chosen: number | undefined): number[] {
  return ascending([0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, ...(chosen === undefined ? [] : [chosen])]);
}

export function temperatureText(value: number): string {
  return new Intl.NumberFormat(activeUiLocale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2
  }).format(value);
}

/** Fewer and fewer layers on the graphics chip; automatic is all of them. */
export function layerSteps(layers: number, chosen: number | undefined): number[] {
  const parts = [0.75, 0.5, 0.25, 0].map((part) => Math.floor(layers * part));
  return ascending(chosen === undefined ? parts : [...parts, chosen]).reverse();
}

// ── Versions ────────────────────────────────────────────────────────────────

export const versionName = ({ bits, version }: LocalVersionRow): string =>
  bits === undefined ? version : `${qualityText(bits)}, ${stepOf(bits)}`;

export function versionSize({ downloadBytes }: LocalVersionRow, here: boolean): string {
  const size = diskSize(downloadBytes);
  return uiText(here ? "localModels.customize.here" : "localModels.text.download", { size });
}

/** What the bar at the bottom says and does while something is changed. */
export function setupVerdict(
  fetch: LocalVersionRow | null,
  tooLarge: boolean
): { text: string; action: string; doubtful: boolean } {
  if (tooLarge) {
    return {
      text: uiText("localModels.customize.doubt"),
      action: uiText(
        fetch ? "localModels.download.startAnyway" : "localModels.customize.applyAnyway"
      ),
      doubtful: true
    };
  }
  return fetch
    ? {
        text: uiText("localModels.customize.fetches", { size: diskSize(fetch.downloadBytes) }),
        action: uiText("localModels.download.start"),
        doubtful: false
      }
    : {
        text: uiText("localModels.customize.nextMessage"),
        action: uiAction("design.applyEdit").label,
        doubtful: false
      };
}
