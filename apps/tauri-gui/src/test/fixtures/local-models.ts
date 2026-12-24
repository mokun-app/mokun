/** Invented local models: one library, the suggestion for it and what a search finds. */

import type {
  FasterEngineHint,
  HubMaker,
  LocalDownloadRow,
  LocalEngineStatus,
  LocalLibraryView,
  LocalModelChoices,
  LocalModelRow,
  LocalModelSetup,
  LocalPacking,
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
  maker: "heron-labs",
  file: "/home/dev/models/acme/Heron-30B-GGUF/Heron-30B-Q6_K.gguf",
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
  maker: "osprey-labs",
  file: "/home/dev/.lmstudio/models/bolt/Osprey-90B-GGUF/Osprey-90B-Q4_K_M.gguf",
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
  maker: "heron-labs",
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
  savedBytes: 0,
  models: []
};

export const engineOff: LocalEngineStatus = {
  phase: "off",
  downloads: [],
  account: { state: "signed-out" },
  suggestions: { phase: "ready", complete: true, best: suggestion, smaller: smallerSuggestion }
};

const packing = (
  repo: string,
  downloads: number,
  patch: Partial<LocalPacking> = {}
): LocalPacking => ({
  repo,
  packer: repo.slice(0, repo.indexOf("/")),
  downloads,
  likes: Math.round(downloads / 200),
  gated: false,
  updatedAt: "2026-11-02T08:00:00.000Z",
  ...patch
});

export const searchRows: LocalSearchRow[] = [
  {
    repo: suggestion.repo,
    name: suggestion.name,
    maker: "heron-labs",
    description:
      "Open mixture-of-experts model that reads text and images, made for coding agents and long documents.",
    images: true,
    tools: true,
    thinking: true,
    releasedAt: "2026-08",
    parameters: 30_000_000_000,
    architecture: "heronmoe",
    contextTokens: 262_144,
    license: "apache-2.0",
    fit: "fits",
    packings: [packing(suggestion.repo, 240_000), packing("birds/Heron-30B-GGUF", 61_000)]
  },
  {
    repo: smallerSuggestion.repo,
    name: smallerSuggestion.name,
    maker: "wren-labs",
    description: "Small model for everyday chat",
    images: false,
    tools: true,
    thinking: false,
    releasedAt: "2026-05-11",
    parameters: 4_000_000_000,
    architecture: "wren",
    contextTokens: 131_072,
    license: "mit",
    fit: "fits",
    packings: [packing(smallerSuggestion.repo, 98_000)]
  },
  {
    repo: "plover/Plover-24B-GGUF",
    name: "Plover 24B",
    maker: "plover",
    images: false,
    tools: true,
    thinking: false,
    fit: "fits",
    packings: [packing("plover/Plover-24B-GGUF", 31_000, { gated: true, likes: 0 })]
  },
  {
    repo: "bolt/Osprey-400B-GGUF",
    name: "Osprey 400B",
    maker: "osprey-labs",
    images: false,
    tools: false,
    thinking: false,
    fit: "tooLarge",
    packings: [packing("bolt/Osprey-400B-GGUF", 12_000)]
  }
];

const mark = (color: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${color}"/><circle cx="20" cy="20" r="9" fill="white"/></svg>`
  )}`;

/** One of the makers has no logo. */
export const makers: HubMaker[] = [
  { id: "heron-labs", name: "Heron Labs", logo: mark("teal") },
  { id: "wren-labs", name: "Wren Labs", logo: mark("indigo") },
  { id: "osprey-labs", name: "Osprey Labs" }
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
