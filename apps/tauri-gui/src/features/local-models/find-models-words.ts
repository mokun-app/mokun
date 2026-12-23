/** What "Find models" says about the selected version: its row, the button and the hint beside it. */

import type {
  LocalLibraryView,
  LocalRepositoryView,
  LocalSearchRow,
  LocalVersionRow
} from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import {
  contextText,
  diskSize,
  licenseText,
  memoryOf,
  memorySize,
  pagesOf,
  placeText,
  qualityNote,
  qualityText,
  stepOf,
  targetFolder
} from "./local-model-text.js";

/** "Packed by unsloth · 262k context · Apache 2.0" */
export function repositoryFacts(
  result: LocalSearchRow,
  repository: LocalRepositoryView | null
): string {
  return [
    uiText("localModels.find.packedBy", { name: result.packer }),
    repository?.trainedTokens === undefined ? null : contextText(repository.trainedTokens),
    licenseText(result.license)
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "Balanced, Q5"; the whole version name in the full list. */
export function versionName(version: LocalVersionRow, full: boolean): string {
  if (version.bits === undefined) return version.version;
  const step = stepOf(version.bits);
  return `${qualityText(version.bits)}, ${full ? (version.quant ?? step) : step}`;
}

export function versionNote(version: LocalVersionRow, recommended: boolean): string | null {
  if (version.installed) return uiText("localModels.find.here");
  if (recommended) return uiText("localModels.recommendedHere");
  return version.bits === undefined ? null : qualityNote(version.bits);
}

export interface VersionAction {
  label: string;
  /** Said beside the button. */
  hint: string | null;
  /** The model is too large here: the button does not lead. */
  warns: boolean;
  enabled: boolean;
}

function hintFor(version: LocalVersionRow, library: LocalLibraryView | null): string | null {
  if (!library || version.installed) return null;
  const { computer } = library;
  const folder = targetFolder(library);
  if (version.downloadBytes > folder.freeBytes) {
    return uiText("localModels.needsSpace", {
      size: diskSize(version.downloadBytes),
      place: placeText(folder)
    });
  }
  if (version.fit === "tooLarge" && version.memory) {
    return uiText("localModels.find.tooLarge", {
      needed: memorySize(memoryOf(version.memory)),
      budget: memorySize(computer.budgetMiB)
    });
  }
  if (version.fit === "tight" && version.contextTokens !== undefined) {
    return uiText("localModels.find.pages", { pages: pagesOf(version.contextTokens) });
  }
  return uiText("localModels.find.leaves", {
    size: diskSize(folder.freeBytes - version.downloadBytes)
  });
}

export function versionAction(
  version: LocalVersionRow | null,
  library: LocalLibraryView | null,
  downloading: boolean
): VersionAction {
  const warns = version?.fit === "tooLarge";
  const label = version?.installed
    ? uiText("localModels.find.here")
    : downloading
      ? uiText("localModels.download.running")
      : uiText(warns ? "localModels.download.startAnyway" : "localModels.download.start");
  const fitsDrive =
    !library || !version || version.downloadBytes <= targetFolder(library).freeBytes;
  return {
    label,
    hint: version ? hintFor(version, library) : null,
    warns,
    enabled: version !== null && !version.installed && !downloading && fitsDrive
  };
}
