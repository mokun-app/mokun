/** What the clients are told about Mokun's own engine and its models (`local-library.ts`). */

import type { DownloadFailureCode } from "./download-file.js";
import type { EngineFailureCode, EnginePhase } from "./engine-types.js";
import type { HubAccountStatus } from "./hub-account.js";
import type { LocalModelChoices } from "./local-engine-settings.js";
import type { DownloadPhase } from "./model-downloads.js";
import type { ModelRootKind } from "./model-roots.js";

/** `tight`: it runs, but the conversation has to stay shorter than usual. */
export type LocalModelFit = "fits" | "tight" | "tooLarge";

/** Memory a model takes here, in MiB. */
export interface LocalMemoryUse {
  modelMiB: number;
  /** The conversation and the space to work on it. */
  conversationMiB: number;
  /** A word table that is read from the disk and takes no memory. */
  tableMiB: number;
}

/** A model on this computer. */
export interface LocalModelRow {
  /** The id chats use: `owner/repo:version`, without an owner for a file that lies loose in a folder. */
  id: string;
  name: string;
  /** Account of the maker on the hub (`HubMaker`); empty where nothing names one. */
  maker: string;
  file: string;
  quant?: string;
  bits?: number;
  sizeBytes: number;
  images: boolean;
  source: ModelRootKind;
  fit: LocalModelFit;
  contextTokens: number;
  memory: LocalMemoryUse;
}

export interface LocalDownloadRow {
  id: string;
  name: string;
  maker: string;
  quant?: string;
  phase: DownloadPhase;
  bytes: number;
  totalBytes: number;
  /** While it runs, once its speed is known. */
  secondsLeft?: number;
  failure?: DownloadFailureCode;
  /** With `disk-full`: what is missing on the drive. */
  missingBytes?: number;
}

/** A model Mokun suggests, with the facts behind the suggestion. */
export interface LocalSuggestionRow {
  id: string;
  repo: string;
  version: string;
  name: string;
  quant?: string;
  bits?: number;
  downloadBytes: number;
  images: boolean;
  license?: string;
  contextTokens: number;
  memory: LocalMemoryUse;
  /** About how fast it writes; absent where only a run could tell. */
  tokensPerSecond?: number;
  /** Public tests its strength is judged by. */
  tests: number;
}

export type LocalSuggestions =
  | { phase: "looking" }
  /** Without `best`, no good model fits this computer. `complete`: the smaller one was looked for too. */
  | { phase: "ready"; complete: boolean; best?: LocalSuggestionRow; smaller?: LocalSuggestionRow }
  | { phase: "failed" };

/** The part that changes by itself; it travels with the state (`AgentState.localEngine`). */
export interface LocalEngineStatus {
  phase: EnginePhase;
  /** The model the phase is about. */
  model?: string;
  /** Memory the loaded model takes. */
  usedMiB?: number;
  /** With `loading`: more to say than that it loads; localized for each client. */
  loadingText?: string;
  failure?: EngineFailureCode;
  /** The reason for the user, where one is known; localized for each client. */
  failureText?: string;
  /** The engine said something before it failed (`getLocalEngineLog`). */
  hasLog?: true;
  downloads: LocalDownloadRow[];
  /** Absent until a client asked for one. */
  suggestions?: LocalSuggestions;
  /** The sign-in at the hub, for models whose publisher asks for an agreement. */
  account: HubAccountStatus;
}

/** An engine of another maker that is quicker with some models. */
export interface FasterEngine {
  id: string;
  name: string;
  url: string;
}

/** Engines worth a look on this computer, and why. */
export interface FasterEngineHint {
  engines: FasterEngine[];
  /** The graphics card they are made for, where that is the reason. */
  card?: string;
  /** Names of the installed models they run from the same file, where that is the reason. */
  models?: string[];
}

/** What the Mokun entry of the Providers page shows. */
export interface LocalLibraryView {
  /** Whether this build carries the engine. */
  available: boolean;
  computer: {
    /** The graphics chip, or the processor where there is none. */
    name: string;
    totalMiB: number;
    /** What a model may take of it. */
    budgetMiB: number;
  };
  /** Where Mokun looks for models: the standard folder first; new models go to the one with `downloads`. */
  folders: LocalModelFolder[];
  /** The user's own engine; absent while the bundled one is used. */
  engine?: LocalEngineFile;
  /** Models other apps have on this computer, listed or not. */
  otherApps: { source: ModelRootKind; models: number }[];
  models: LocalModelRow[];
  /** Disk space of what the engine has read and keeps, so chats start at once (`saved-states.ts`). */
  savedBytes: number;
  /** Absent when there is none, or the user put it away. */
  faster?: FasterEngineHint;
}

export interface LocalModelFolder {
  path: string;
  /** Mokun's own, which is always there. */
  standard: boolean;
  /** New models go here. */
  downloads: boolean;
  /** False when its drive is not connected. */
  connected: boolean;
  freeBytes: number;
  models: number;
}

/** A `llama-server` of the user's own. */
export interface LocalEngineFile {
  path: string;
  /** False when nothing is there any more. */
  found: boolean;
}

/** A model being customized: what the choices come to here. */
export interface LocalModelSetup {
  id: string;
  name: string;
  repo: string;
  version: string;
  source: ModelRootKind;
  /** The choices this answer is about; what is absent is automatic. */
  choices: LocalModelChoices;
  contextTokens: number;
  shortestTokens: number;
  /** The longest conversation the model was trained for. */
  trainedTokens: number;
  /** What Mokun takes where nothing is chosen, the other choices given. */
  automatic: { contextTokens: number; idleMinutes: number; tableOnDisk: boolean };
  /** Absent when the engine cannot tell. */
  need?: {
    fit: LocalModelFit;
    /** What a model may take here. */
    budgetMiB: number;
    /** The weights, and the part that sees images. */
    modelMiB: number;
    /** The word table where it is kept in memory. */
    tableMiB: number;
    /** The conversation and the space to work on it. */
    conversationMiB: number;
    /** The longest conversation that fits; 0 when none does. */
    longestTokens: number;
  };
  /** Only for a model that has one. */
  /** `slowDrive`: its drive answers too slowly to read from it while the model writes. */
  wordTable?: { sizeMiB: number; onDisk: boolean; slowDrive?: boolean };
  /** The most that can go on the graphics chip. */
  layers?: number;
  /** Whether it comes with a part that sees images. */
  images: boolean;
  /** The first of the typed start options that is not allowed. */
  refusedOption?: string;
}

/** One model in the results of a search. */
export interface LocalSearchRow {
  /** Where its files are taken from unless another packing is chosen. */
  repo: string;
  name: string;
  /** Account of the maker on the hub (`HubMaker`). */
  maker: string;
  /** One sentence, in English; absent where nobody wrote a reliable one. */
  description?: string;
  images: boolean;
  tools: boolean;
  thinking: boolean;
  /** Day the model came out, or its files were put up. */
  releasedAt?: string;
  parameters?: number;
  architecture?: string;
  /** The longest conversation it was trained for. */
  contextTokens?: number;
  license?: string;
  /** Judged by the number of weights alone; absent when that leaves it open. */
  fit?: "fits" | "tooLarge";
  /** Everyone who packed it, that of `repo` first. */
  packings: LocalPacking[];
}

/** A repository that holds a model's files. */
export interface LocalPacking {
  repo: string;
  packer: string;
  /** In the last month. */
  downloads: number;
  likes: number;
  /** The maker wants to be asked first, on the website. */
  gated: boolean;
  updatedAt?: string;
}

export interface LocalVersionRow {
  version: string;
  quant?: string;
  bits?: number;
  /** One of the few that differ noticeably; the others are finer steps between them. */
  main: boolean;
  downloadBytes: number;
  installed: boolean;
  /** Absent until measured. */
  fit?: LocalModelFit;
  memory?: LocalMemoryUse;
  contextTokens?: number;
  /** It fits, but writes too slowly here to work with. */
  slow?: true;
}

export interface LocalRepositoryView {
  repo: string;
  name: string;
  packer: string;
  /** The publisher asks for an agreement this user has not given, or nobody is signed in. */
  gated: boolean;
  images: boolean;
  /** The longest conversation it was trained for. */
  trainedTokens?: number;
  /** The version Mokun would take here; absent when none fits or nothing was measured. */
  recommended?: string;
  versions: LocalVersionRow[];
}

/** `refused`: a start option that is not allowed; `too-wide`: a folder that holds everything of the user. */
export type LocalLibraryErrorCode =
  "not-found" | "gated" | "busy" | "unreachable" | "refused" | "too-wide" | "in-use";
