/** Invented local models: one library, the suggestion for it and what a search finds. */

import type {
  FasterEngineHint,
  LocalDownloadRow,
  LocalEngineStatus,
  LocalLibraryView,
  LocalModelChoices,
  LocalModelRow,
  LocalModelSetup,
  LocalRepositoryView,
  LocalSearchRow,
  LocalSuggestionRow
} from "@mokun/runtime/ipc/browser";

const GB = 1_000_000_000;

export const suggestion: LocalSuggestionRow = {
  id: "acme/Heron-30B-GGUF:Q6_K",
  repo: "acme/Heron-30B-GGUF",
  version: "Q6_K",
  name: "Heron 30B",
  quant: "Q6_K",
  bits: 6,
  downloadBytes: 25.1 * GB,
  images: true,
  license: "apache-2.0",
  contextTokens: 131_072,
  memory: { modelMiB: 24_600, conversationMiB: 5_100, tableMiB: 0 },
  tokensPerSecond: 48,
  tests: 6
};

export const smallerSuggestion: LocalSuggestionRow = {
  ...suggestion,
  id: "acme/Wren-4B-GGUF:Q8_0",
  repo: "acme/Wren-4B-GGUF",
  version: "Q8_0",
  name: "Wren 4B",
  quant: "Q8_0",
  bits: 8,
  downloadBytes: 4.4 * GB,
  memory: { modelMiB: 4_300, conversationMiB: 1_200, tableMiB: 0 },
  tokensPerSecond: 95
};

export const ownModel: LocalModelRow = {
  id: suggestion.id,
  name: suggestion.name,
  quant: "Q6_K",
  bits: 6,
  sizeBytes: suggestion.downloadBytes,
  images: true,
  source: "own",
  fit: "fits",
  contextTokens: suggestion.contextTokens,
  memory: suggestion.memory
};

export const otherAppsModel: LocalModelRow = {
  ...ownModel,
  id: "bolt/Osprey-90B-GGUF:Q4_K_M",
  name: "Osprey 90B",
  quant: "Q4_K_M",
  bits: 4,
  sizeBytes: 54.2 * GB,
  images: false,
  source: "lmstudio",
  fit: "tooLarge",
  contextTokens: 32_768,
  memory: { modelMiB: 53_000, conversationMiB: 4_000, tableMiB: 0 }
};

export const runningDownload: LocalDownloadRow = {
  id: suggestion.id,
  name: suggestion.name,
  quant: "Q6_K",
  phase: "running",
  bytes: 9.8 * GB,
  totalBytes: suggestion.downloadBytes,
  secondsLeft: 340
};

export const standardFolder: LocalLibraryView["folders"][number] = {
  path: "/home/dev/models",
  standard: true,
  downloads: true,
  connected: true,
  freeBytes: 210 * GB,
  models: 0
};

export const emptyLibrary: LocalLibraryView = {
  available: true,
  computer: { name: "Example GPU", totalMiB: 65_536, budgetMiB: 49_152 },
  folders: [standardFolder],
  otherApps: [{ source: "lmstudio", models: 1 }],
  models: []
};

export const engineOff: LocalEngineStatus = {
  phase: "off",
  downloads: [],
  suggestions: { phase: "ready", complete: true, best: suggestion, smaller: smallerSuggestion }
};

export const searchRows: LocalSearchRow[] = [
  {
    repo: suggestion.repo,
    name: suggestion.name,
    packer: "acme",
    downloads: 240_000,
    images: true,
    gated: false,
    license: "apache-2.0",
    fit: "fits"
  },
  {
    repo: smallerSuggestion.repo,
    name: smallerSuggestion.name,
    packer: "acme",
    downloads: 98_000,
    images: false,
    gated: false,
    license: "mit",
    fit: "fits"
  },
  {
    repo: "bolt/Osprey-400B-GGUF",
    name: "Osprey 400B",
    packer: "bolt",
    downloads: 12_000,
    images: false,
    gated: false,
    fit: "tooLarge"
  }
];

const version = (
  name: string,
  bits: number,
  gigabytes: number,
  patch: Partial<LocalRepositoryView["versions"][number]> = {}
): LocalRepositoryView["versions"][number] => ({
  version: name,
  quant: name,
  bits,
  main: true,
  downloadBytes: gigabytes * GB,
  installed: false,
  fit: "fits",
  memory: { modelMiB: gigabytes * 954, conversationMiB: 5_100, tableMiB: 0 },
  contextTokens: suggestion.contextTokens,
  ...patch
});

export const repository: LocalRepositoryView = {
  repo: suggestion.repo,
  name: suggestion.name,
  packer: "acme",
  gated: false,
  images: true,
  trainedTokens: 262_144,
  recommended: "Q6_K",
  versions: [
    version("Q8_0", 8, 32.4, { fit: "tight", contextTokens: 65_536 }),
    version("Q6_K", 6, 25.1),
    version("Q5_K_M", 5, 21.4),
    version("Q5_K_S", 5, 20.8, { main: false }),
    version("Q4_K_M", 4, 18.3),
    version("F16", 16, 61, { fit: "tooLarge" })
  ]
};

/** What the choices come to, worked out roughly like the runtime does. */
export function setupOf(choices: LocalModelChoices = {}, downloadBytes?: number): LocalModelSetup {
  const contextTokens = choices.contextTokens ?? 131_072;
  const loaded = choices.tableOnDisk === false;
  const scale = (downloadBytes ?? ownModel.sizeBytes) / ownModel.sizeBytes;
  const perToken = (choices.cacheBits === 8 ? 5_100 / 2 : 5_100) / 131_072;
  const refused = /--port\b/.exec(choices.startOptions ?? "")?.[0];
  return {
    id: ownModel.id,
    name: ownModel.name,
    repo: suggestion.repo,
    version: suggestion.version,
    source: "own",
    choices,
    contextTokens,
    shortestTokens: 32_768,
    trainedTokens: 262_144,
    automatic: { contextTokens: 131_072, idleMinutes: 30, tableOnDisk: true },
    need: {
      fit: "fits",
      budgetMiB: emptyLibrary.computer.budgetMiB,
      modelMiB: 24_600 * scale,
      tableMiB: loaded ? 20_900 : 0,
      conversationMiB: contextTokens * perToken,
      longestTokens: 262_144
    },
    wordTable: { sizeMiB: 20_900, onDisk: !loaded },
    layers: 48,
    images: true,
    ...(refused ? { refusedOption: refused } : {})
  };
}

/** What a computer with a new NVIDIA card is told. */
export const fasterEngines: FasterEngineHint = {
  card: "NVIDIA GeForce RTX 5080",
  engines: [
    { id: "basalt", name: "Basalt", url: "https://example.com/basalt" },
    { id: "ninfer", name: "NInfer", url: "https://example.com/ninfer" }
  ]
};
