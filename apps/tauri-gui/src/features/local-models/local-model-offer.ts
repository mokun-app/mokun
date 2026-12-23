/**
 * What Mokun's own engine puts in front of someone without a model: the search
 * for one that suits this computer, the suggestion, its download, the finished
 * model. Pure; `LocalModelOfferCard` shows it. Swift twin: `LocalModelOffer.swift`.
 */

import type {
  LocalDownloadRow,
  LocalEngineStatus,
  LocalLibraryView,
  LocalModelRow,
  LocalSuggestionRow
} from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import {
  BYTES_PER_MIB,
  diskSize,
  memoryOf,
  memoryShare,
  memorySize,
  pagesOf,
  qualityText,
  stepOf,
  targetFolder,
  wordsPerSecond
} from "./local-model-text.js";

export type LocalModelOffer =
  | { kind: "looking" }
  /** Hugging Face did not answer. */
  | { kind: "unreachable" }
  /** No good model fits this computer. */
  | { kind: "none" }
  | { kind: "suggested"; suggestion: LocalSuggestionRow }
  | { kind: "downloading"; download: LocalDownloadRow }
  | { kind: "installed"; model: LocalModelRow; inUse: boolean };

/** Null in a build without the engine and until the first answer is there. */
export function localModelOffer(input: {
  status: LocalEngineStatus | null;
  library: LocalLibraryView | null;
  /** A download that left the list and is not in the library yet. */
  arriving: LocalDownloadRow | null;
  /** The local model chats run on. */
  inUse: string | null;
  prefersSmaller: boolean;
}): LocalModelOffer | null {
  const { status, library, inUse } = input;
  if (!status) return null;
  const download = status.downloads[0] ?? input.arriving;
  if (download) return { kind: "downloading", download };
  const own = library?.models.filter((model) => model.source === "own") ?? [];
  const model = own.find((candidate) => candidate.id === inUse) ?? own[0];
  if (model) return { kind: "installed", model, inUse: model.id === inUse };
  const suggestions = status.suggestions;
  switch (suggestions?.phase) {
    case undefined:
      return null;
    case "looking":
      return { kind: "looking" };
    case "failed":
      return { kind: "unreachable" };
    case "ready": {
      const suggestion = (input.prefersSmaller && suggestions.smaller) || suggestions.best;
      return suggestion ? { kind: "suggested", suggestion } : { kind: "none" };
    }
  }
}

/** The suggestion needs more space than the chosen drive has. */
export function lacksSpace(
  suggestion: LocalSuggestionRow,
  library: LocalLibraryView | null
): boolean {
  return library !== null && targetFolder(library).freeBytes < suggestion.downloadBytes;
}

/** Nothing arrives by itself any more. */
export const downloadStands = (download: LocalDownloadRow): boolean =>
  download.phase === "paused" || download.phase === "failed";

export interface SuggestionReason {
  title: string;
  text: string;
}

function diskReason(suggestion: LocalSuggestionRow): string {
  const size = diskSize(suggestion.downloadBytes);
  const { tableMiB } = suggestion.memory;
  return tableMiB > 0
    ? uiText("localModels.why.table", { size, table: diskSize(tableMiB * BYTES_PER_MIB) })
    : size;
}

/** The rows of "Why this one?". */
export function suggestionReasons(suggestion: LocalSuggestionRow): SuggestionReason[] {
  const words = wordsPerSecond(suggestion.tokensPerSecond ?? 0);
  return [
    ...(suggestion.tests > 0
      ? [
          {
            title: uiText("localModels.why.strength"),
            text: uiText("localModels.why.tests", { count: suggestion.tests })
          }
        ]
      : []),
    ...(suggestion.bits === undefined
      ? []
      : [
          {
            title: uiText("localModels.quality"),
            text: `${qualityText(suggestion.bits)} (${stepOf(suggestion.bits)})`
          }
        ]),
    ...(words === null
      ? []
      : [
          {
            title: uiText("localModels.why.speed"),
            text: uiText("localModels.why.words", { words })
          }
        ]),
    { title: uiText("localModels.why.onDisk"), text: diskReason(suggestion) }
  ];
}

/** "The model takes 31 GB, a conversation of up to 200 pages 7 GB. The rest stays free." */
export function memoryReason(suggestion: LocalSuggestionRow): string {
  return uiText("localModels.why.memory", {
    model: memorySize(suggestion.memory.modelMiB),
    pages: pagesOf(suggestion.contextTokens),
    conversation: memorySize(suggestion.memory.conversationMiB)
  });
}

// ── The engine's state ──────────────────────────────────────────────────────

export interface EngineStateLine {
  text: string;
  /** Why it failed, where that is known. */
  reason?: string;
  tone: "working" | "failed" | "ready";
}

/** Null while no model is loaded. */
export function engineStateLine(
  status: LocalEngineStatus | null,
  library: LocalLibraryView | null
): EngineStateLine | null {
  const model = library?.models.find((candidate) => candidate.id === status?.model)?.name;
  switch (status?.phase) {
    case undefined:
    case "off":
    case "stopping":
      return null;
    case "waiting":
      return { text: uiText("app.domain.generation.status.waitingForModel"), tone: "working" };
    case "loading":
      return {
        text: model
          ? uiText("localModels.page.loading", { model })
          : uiText("localModels.page.loadingAny"),
        tone: "working"
      };
    case "failed":
      return {
        text: model
          ? uiText("localModels.page.failed", { model })
          : uiText("localModels.page.failedAny"),
        ...(status.failureText ? { reason: status.failureText } : {}),
        tone: "failed"
      };
    case "ready":
      return {
        text:
          status.usedMiB === undefined || !library
            ? uiText("localModels.page.loaded")
            : uiText("localModels.page.loadedMemory", {
                used: memorySize(status.usedMiB),
                total: memorySize(library.computer.totalMiB)
              }),
        tone: "ready"
      };
  }
}

export const takesText = (suggestion: LocalSuggestionRow, library: LocalLibraryView): string =>
  uiText("localModels.text.takes", {
    share: memoryShare(memoryOf(suggestion.memory), library.computer.totalMiB)
  });
