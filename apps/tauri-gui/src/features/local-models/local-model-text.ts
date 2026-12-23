/**
 * Facts about local models in words a person without background knowledge can
 * use: sizes, how exact a version is, how long a conversation gets, what went
 * wrong. Swift twin: `LocalModelText.swift`.
 */

import type {
  LocalDownloadRow,
  LocalLibraryView,
  LocalMemoryUse,
  LocalModelFit,
  LocalModelRow
} from "@mokun/runtime/ipc/browser";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";

type OtherApp = LocalLibraryView["otherApps"][number];
type Folder = LocalLibraryView["folders"][number];

/** @provenance external */
export const BYTES_PER_MIB = 1_048_576;
/** @provenance external - an English word is about three quarters of a token */
const WORDS_PER_TOKEN = 0.75;
/** @provenance external - a printed page of about 500 words */
const TOKENS_PER_PAGE = 650;

/** Whole units from ten up, one decimal below; a line never ends between the number and its unit. */
function sized(bytes: number, step: 1000 | 1024): string {
  const units = ["gigabyte", "megabyte", "kilobyte"] as const;
  const at = units.findIndex((_, index) => bytes >= step ** (3 - index));
  const index = at < 0 ? units.length - 1 : at;
  const value = bytes / step ** (3 - index);
  return new Intl.NumberFormat(activeUiLocale, {
    style: "unit",
    unit: units[index]!,
    maximumFractionDigits: index === 0 && value < 9.95 ? 1 : 0
  })
    .format(value)
    .replace(/\s/g, "\u00A0");
}

/** A size on disk or on the wire. */
export const diskSize = (bytes: number): string => sized(bytes, 1000);
/** Memory, counted like the computer's own: 65,536 MiB are 64 GB. */
export const memorySize = (mib: number): string => sized(mib * BYTES_PER_MIB, 1024);

export const memoryOf = (memory: LocalMemoryUse): number =>
  memory.modelMiB + memory.conversationMiB;

/** "38 GB of 64 GB" */
export function memoryShare(usedMiB: number, totalMiB: number): string {
  return uiText("localModels.text.share", {
    used: memorySize(usedMiB),
    total: memorySize(totalMiB)
  });
}

export function contextText(tokens: number): string {
  return uiText("onboarding.model.status.context", { count: Math.floor(tokens / 1000) });
}

function rounded(value: number, step: number): number {
  return Math.max(step, Math.round(value / step) * step);
}

/** Pages of conversation, as a number one would say. */
export function pagesOf(tokens: number): number {
  const pages = tokens / TOKENS_PER_PAGE;
  return rounded(pages, pages >= 100 ? 50 : pages >= 20 ? 10 : 5);
}

/** Null where it writes too slowly for a round number. */
export function wordsPerSecond(tokens: number): number | null {
  const words = tokens * WORDS_PER_TOKEN;
  return words < 2.5 ? null : rounded(words, 5);
}

export function readsText(images: boolean): string {
  return uiText(images ? "localModels.text.readsImages" : "localModels.text.readsText");
}

/** "Q6": the step a version name such as `UD-Q6_K_XL` stands for. */
export const stepOf = (bits: number): string => `Q${Math.floor(bits)}`;

type QualityLevel = "veryCompact" | "compact" | "balanced" | "close" | "original";

function levelOf(bits: number): QualityLevel {
  return bits < 4
    ? "veryCompact"
    : bits < 5
      ? "compact"
      : bits < 6
        ? "balanced"
        : bits < 8
          ? "close"
          : "original";
}

export const qualityText = (bits: number): string =>
  uiText(`localModels.qualityLevel.${levelOf(bits)}`);
export const qualityNote = (bits: number): string =>
  uiText(`localModels.qualityLevel.${levelOf(bits)}Note`);

export const fitText = (fit: LocalModelFit): string => uiText(`localModels.fit.${fit}`);

/** `apache-2.0` as people write it; a tag that names no license is left out. */
export function licenseText(tag: string | undefined): string | null {
  if (!tag || tag === "other" || tag === "unknown") return null;
  if (tag.length <= 3) return tag.toUpperCase();
  const words = tag.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ── Downloads ───────────────────────────────────────────────────────────────

export function timeLeftText(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 90
    ? uiText("localModels.download.minutesLeft", { count: minutes })
    : uiText("localModels.download.hoursLeft", { hours: Math.round(minutes / 60) });
}

/** "12 GB of 52 GB · about 9 min left" */
export function progressText(download: LocalDownloadRow): string {
  const amount = uiText("localModels.text.share", {
    used: diskSize(download.bytes),
    total: diskSize(download.totalBytes)
  });
  return download.phase === "running" && download.secondsLeft !== undefined
    ? `${amount} · ${timeLeftText(download.secondsLeft)}`
    : amount;
}

export function failureText(download: LocalDownloadRow): string {
  switch (download.failure) {
    case "disk-full":
      return download.missingBytes === undefined
        ? uiText("localModels.failure.diskFull")
        : uiText("localModels.failure.diskFullBy", { size: diskSize(download.missingBytes) });
    case "folder-unavailable":
      return uiText("localModels.failure.folder");
    case "damaged":
      return uiText("localModels.failure.damaged");
    case "gated":
      return uiText("localModels.failure.gated");
    case "gone":
      return uiText("localModels.failure.gone");
    default:
      return uiText("localModels.failure.unreachable");
  }
}

// ── Other apps ──────────────────────────────────────────────────────────────

/** The app that downloaded a model; null for Mokun itself. */
export function sourceName(source: LocalModelRow["source"]): string | null {
  switch (source) {
    case "own":
    case "folder":
      return null;
    case "lmstudio":
      return "LM Studio";
    case "huggingface":
      return "Hugging Face";
  }
}

/** Named where only one app's models are here. */
function onlyApp(apps: readonly OtherApp[]): { name: string; models: number } | null {
  const [app] = apps;
  const name = apps.length === 1 && app ? sourceName(app.source) : null;
  return app && name ? { name, models: app.models } : null;
}

export function alsoUseText(apps: readonly OtherApp[]): string {
  const app = onlyApp(apps);
  return app
    ? uiText("localModels.text.alsoUseOne", { app: app.name })
    : uiText("localModels.text.alsoUseMany");
}

/** `more`: models from folders the user added. */
export function noSecondCopyText(apps: readonly OtherApp[], more = 0): string {
  const count = apps.reduce((sum, app) => sum + app.models, more);
  return uiText("localModels.text.noSecondCopy", {
    models: uiText("providers.badge.models", { count })
  });
}

/** "4 in LM Studio's folder, no second copy" */
export function whereFoundText(apps: readonly OtherApp[]): string {
  const app = onlyApp(apps);
  return app
    ? uiText("localModels.text.whereFound", { number: app.models, app: app.name })
    : noSecondCopyText(apps);
}

/** "Q6 · 52 GB · 131k context · LM Studio · Customized" */
export function modelFacts(model: LocalModelRow, customized = false): string {
  return [
    model.bits === undefined ? model.quant : stepOf(model.bits),
    diskSize(model.sizeBytes),
    contextText(model.contextTokens),
    sourceName(model.source),
    customized ? uiText("localModels.customize.done") : null
  ]
    .filter(Boolean)
    .join(" · ");
}

// ── Folder ──────────────────────────────────────────────────────────────────

/** `D:` on Windows, the label of a mounted drive on Linux; null for a folder on the system's own drive. */
export function driveOf(path: string): string | null {
  const letter = /^([A-Za-z]:)[\\/]/.exec(path);
  if (letter) return letter[1]!.toUpperCase();
  const mounted = /^(?:\/run)?\/media\/[^/]+\/([^/]+)|^\/mnt\/([^/]+)|^\/Volumes\/([^/]+)/.exec(
    path
  );
  return mounted ? (mounted[1] ?? mounted[2] ?? mounted[3] ?? null) : null;
}

/** "On this computer, 212 GB free"; an added folder on another drive goes by the drive's name. */
export function placeText(folder: Folder): string {
  // Texts put the place before a full stop of their own.
  if (!folder.connected) return uiText("localModels.failure.folder").replace(/[.。]$/, "");
  const size = diskSize(folder.freeBytes);
  const drive = folder.standard ? null : driveOf(folder.path);
  return drive
    ? uiText("localModels.text.onDrive", { drive, size })
    : uiText("localModels.text.onThisComputer", { size });
}

/** The last part of a path of either kind. */
export const fileName = (path: string): string =>
  path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

export function folderName(folder: Folder): string {
  if (folder.standard) return uiText("localModels.page.folder");
  return fileName(folder.path);
}

/** "On this computer, 212 GB free · 4 models" */
export function folderFacts(folder: Folder): string {
  if (!folder.connected || folder.models === 0) return placeText(folder);
  return `${placeText(folder)} · ${uiText("providers.badge.models", { count: folder.models })}`;
}

/** Where new models go. */
export const targetFolder = (library: LocalLibraryView): Folder =>
  library.folders.find((folder) => folder.downloads) ?? library.folders[0]!;

export const engineGoneText = (path: string): string =>
  uiText("localModels.engineFile.gone", { path });

/** "New models go to Archive · Drive Travel, 1.4 TB free"; what stops the models comes first. */
export function whereKeptText(library: LocalLibraryView): string {
  if (library.engine && !library.engine.found) return engineGoneText(library.engine.path);
  const folder = targetFolder(library);
  const gone = library.folders.filter((row) => !row.connected && !row.downloads).length;
  return [
    uiText("localModels.folders.goTo", { folder: folderName(folder) }),
    placeText(folder),
    gone > 0 ? uiText("localModels.folders.missing", { count: gone }) : null
  ]
    .filter(Boolean)
    .join(" · ");
}
