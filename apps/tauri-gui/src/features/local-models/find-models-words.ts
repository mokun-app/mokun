/** What "Find models" says about the selected version: its row, the button and the hint beside it. */

import type {
  LocalLibraryView,
  LocalPacking,
  LocalSearchRow,
  LocalVersionRow
} from "@mokun/runtime/ipc/browser";
import { sinceText } from "../../domain/browser-launchpad.js";
import { uiText } from "../../i18n/ui-text.js";
import { compactNumber } from "../chat/ComposerContextPopover.js";
import {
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
import { makerName, type ModelMakers } from "./use-model-makers.js";

export interface Ability {
  id: "images" | "tools" | "thinking";
  glyph: string;
  title: string;
}

/** What a model can do beyond writing text. */
export function abilitiesOf(result: LocalSearchRow): Ability[] {
  const all: Ability[] = [
    { id: "images", glyph: "eye", title: uiText("localModels.ability.images") },
    { id: "tools", glyph: "wrench", title: uiText("localModels.ability.tools") },
    { id: "thinking", glyph: "lightbulb", title: uiText("localModels.ability.thinking") }
  ];
  return all.filter(({ id }) => result[id]);
}

/** Takes a full ISO time, a day alone, or a month alone. */
function agoText(day: string | undefined, now: number): string | null {
  const at = Date.parse(day ?? "");
  return Number.isNaN(at) ? null : sinceText(at, now);
}

const joined = (parts: ReadonlyArray<string | null>): string => parts.filter(Boolean).join(" · ");

/** "Google · 4 months ago" */
export const originText = (result: LocalSearchRow, makers: ModelMakers, now: number): string =>
  joined([result.maker ? makerName(makers, result.maker) : null, agoText(result.releasedAt, now)]);

export const downloadsText = (downloads: number): string =>
  uiText("localModels.find.downloads", { number: compactNumber(downloads) });

/** "412K downloads last month · 1.2K likes · Updated 6 days ago" */
export function usageText(packing: LocalPacking, now: number): string {
  const updated = agoText(packing.updatedAt, now);
  return joined([
    downloadsText(packing.downloads),
    packing.likes > 0
      ? uiText("localModels.find.likes", { number: compactNumber(packing.likes) })
      : null,
    updated ? uiText("localModels.find.updated", { when: updated }) : null
  ]);
}

export function factsOf(result: LocalSearchRow): { name: string; value: string }[] {
  const facts: [string, string | null | undefined][] = [
    [
      uiText("localModels.fact.parameters"),
      result.parameters === undefined ? null : compactNumber(result.parameters)
    ],
    [uiText("localModels.fact.architecture"), result.architecture],
    [
      uiText("localModels.fact.context"),
      result.contextTokens === undefined ? null : compactNumber(result.contextTokens)
    ],
    [uiText("localModels.fact.license"), licenseText(result.license)]
  ];
  return facts.flatMap(([name, value]) => (value ? [{ name, value }] : []));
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
  if (version.slow) return uiText("localModels.find.slow");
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
