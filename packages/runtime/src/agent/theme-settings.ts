import { DEFAULT_REQUEST_TIMEOUT_MS } from "@mokun/core";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "../models/context-window-discovery.js";

export type CavemanLevel = "off" | "lite" | "full" | "ultra";
export type ToonOutput = "off" | "on";
export type ToonDelimiter = "comma" | "tab" | "pipe";
/** Thinking level id — legacy fast/auto/deep plus provider-declared levels. */
export type ChatThinkingMode = string;
/** Swift GUI appearance. */
export type AppearanceThemeId = "system" | "light" | "dark";
/** OS notification level — see `AppSettings.notificationLevel`. */
export type NotificationLevel = "off" | "important" | "all";
export type AnswerLength = "brief" | "balanced" | "thorough";
export type AnswerTone = "playful" | "warm" | "neutral";

export interface AppSettings {
  themeId: AppearanceThemeId;
  maxContextTokens: number;
  /** Use provider/model discovery instead of the manual maxContextTokens cap. */
  autoDetectContextLength: boolean;
  /**
   * Revalidate the settings provider's model catalog in the background when a
   * client connects and it is missing or expired. Off: the cached catalog is
   * still served, and only a picker or Settings action fetches.
   */
  autoRefreshModels: boolean;
  showTokenCounts: boolean;
  /** @deprecated Use provider + provider-specific fields instead. Kept for migration. */
  providerUrl: string;
  /** @deprecated Use provider + provider-specific fields instead. Kept for migration. */
  providerApiKey: string;
  requestTimeoutMs: number;
  maxRetries: number;
  safetyBufferPercent: number;
  maxTurns: number;
  maxImageSizeMb: number;
  /** Main model — the composer pick. The only owner of the main model. */
  defaultModel: string;
  /** Sub-agent model (empty = main model). Only read when {@link subAgentsEnabled}. */
  subAgentModel: string;
  /**
   * Optional sub-agent provider override (empty = use {@link provider}).
   * Enables mixes like a remote sub-agent beside a local main model.
   */
  subAgentProvider: string;
  docSyncEnabled: boolean;
  docSyncTech: string;
  mcpEnabled: boolean;
  /** Connectors (by server name) this project switches off for itself; stored in the project's own settings file only. */
  disabledMcpServers?: string[];
  /** Skills (by id) this project switches off for itself; stored in the project's own settings file only. */
  disabledSkills?: string[];
  cavemanLevel: CavemanLevel;
  // Personalization (Settings › Personalization, onboarding): answer style plus two
  // free texts, additive to the system prompt in every mode. Owner: `personalization.ts`.
  /** How long answers run. `balanced` is today's behavior. */
  answerLength?: AnswerLength;
  /** Voice of conversational replies. `neutral` is today's base voice. */
  answerTone?: AnswerTone;
  /** Headings and lists in longer answers (`true` is today's behavior). */
  answerStructure?: boolean;
  /** Emoji allowed in replies (`false` is today's behavior). */
  answerEmoji?: boolean;
  /** `auto` = reply in the user's language; otherwise a BCP-47 tag (`de`, `pt-BR`). */
  answerLanguage?: string;
  /** What start views and the model call the user — one trimmed line, at most 60 characters. */
  preferredName?: string;
  /** "What should Mokun know about you?" — trimmed, at most 1,500 characters. */
  aboutUser?: string;
  /** "How should Mokun respond?" — trimmed, at most 1,500 characters. */
  responseInstructions?: string;
  toonOutput: ToonOutput;
  toonDelimiter: ToonDelimiter;
  sessionAutoSave: boolean;
  sessionPath: string;
  /** Maximum number of recent user turns to include in LLM context.
   *  30 is the local-small default. Hosted / local_capable raise the floor at
   *  runtime via `resolveMaxContextMessages` — token budget is the real cap. */
  maxContextMessages: number;
  /** Master on/off for the skill injection system. */
  skillsEnabled: boolean;
  /** Shell command allowlist — patterns that are auto-approved without prompting.
   *  Each entry is a prefix or exact match string (e.g. "npm", "git", "ls").
   *  Commands not on the list will be shown in a permission dialog before running.
   *  An empty array means every shell command requires approval.
   */
  allowedCommands: string[];
  /** When true, all shell commands are auto-approved (legacy behaviour). */
  shellAutoApprove: boolean;
  /**
   * OS sandbox for agent shell / verifiers via Seatbelt, bwrap, or srt-win.
   * prefer = wrap when the helper exists; require = fail closed; off = unsandboxed.
   */
  shellOsSandboxMode?: "off" | "prefer" | "require";
  /**
   * When true, sandboxed shells get unrestricted outbound network.
   * When false (default), the sandbox reaches loopback only — retry with
   * escalate=true (user prompt) for npm/curl/docker/git-push over the network.
   */
  shellSandboxFullNetwork?: boolean;
  /**
   * Sandboxed commands may run local servers (a dev server the agent opens in
   * the browser pane). Default on; macOS only (see `ShellSandboxConfig`).
   */
  shellSandboxLocalServers?: boolean;
  /**
   * Opt-in: sandboxed commands reach the Docker daemon socket and read the
   * registry auth config. Off by default — the socket is daemon-level power,
   * granted once like full network (macOS Seatbelt profile).
   */
  shellSandboxDockerAccess?: boolean;
  /** workspace-write (default) or read-only project tree (tmp/cache still writable). */
  shellSandboxFilesystem?: "workspace-write" | "read-only";
  /**
   * Override catalog-derived local model reliability tier for serving-class /
   * strictness (`auto` follows the model-runtime catalog).
   */
  modelReliabilityTierOverride?: "auto" | "fragile" | "capable";
  /** Active session ID for this workspace. Persisted so the right session is restored on restart. */
  activeSessionId?: string;
  /** Chat-mode thinking behavior: auto keeps role defaults, fast disables it, deep opts in. */
  chatThinkingMode: ChatThinkingMode;
  /**
   * The level last picked while each model was active (`thinkingModeModelKey`).
   * A model with an entry gets it back when a chat runs on it again; any other
   * model falls back to `chatThinkingMode`.
   */
  chatThinkingModeByModel?: Record<string, ChatThinkingMode>;
  /** Answer reveal pacing in chat: smooth typewriter vs instant token snap. */
  chatStreamRevealMode?: "smooth" | "instant";
  /** Show the animated coffee-cup desk pet beside the chat (opt-in, presentation only). */
  companionPetEnabled?: boolean;
  /**
   * The version of the bundled-model terms (`speech/speech-terms.ts`) the user accepted; absent
   * until they did. Read-aloud and talk mode refuse while it is below the runtime's version.
   */
  speechTermsAcceptedVersion?: number;
  /**
   * A catalog voice id (`speech-voices.ts`); absent or `""` = the engine's default for the text's
   * language. `""` is the explicit reset: an absent key is kept by a whole-settings save.
   */
  speechVoiceId?: string;
  /** Speaking pace of read-aloud and talk mode; 1 is natural (absent = 1). */
  speechSpeed?: number;
  /**
   * Look places in answers up online (map on the place card). Off: no
   * geocoder request leaves the machine (`agent/presentation/place-geocoder.ts`)
   * and clients draw no map.
   */
  mapLookupOnline?: boolean;
  /**
   * Which OS notifications the clients post: `off`, `important` (a chat needs
   * you, or a run failed / stopped without finishing) or `all` (+ finished
   * runs). Clients route events through `contracts/notification-levels.json`.
   */
  notificationLevel?: NotificationLevel;
  /**
   * Ask before writes: off (default, autonomy), risky (medium+ risk tools — e.g.
   * delete), or all (every write tool). Uses the existing permission plane.
   */
  writeReviewMode?: "off" | "risky" | "all";
  /**
   * Expose the browser pane's developer tools to the agent: the `console` /
   * `network` readers and the `evaluate` action (which runs page code and asks
   * the user first). Off by default — DevTools depth is opt-in.
   */
  browserDeveloperMode?: boolean;
  /**
   * What the browser pane's address bar searches with when the user types
   * something that is not an address: an engine id from
   * `BROWSER_SEARCH_ENGINES` (`tools/browser-pane/browser-pane-search-engines.ts`).
   */
  browserSearchEngine?: string;
  /** The `custom` engine's URL template; `%s` stands for the search terms. */
  browserSearchEngineCustomUrl?: string;
  /**
   * A plain chat reaches a design medium: `get_artifact_craft` with a medium
   * returns that medium's Design-pack skill as its result. On by default, and
   * served only where `designSkillsServeChat` allows it; Design projects are
   * unaffected.
   */
  designEverywhere?: boolean;
  /**
   * Chat builtins the user switched off (Settings › Active tools): kept off the
   * chat tool block, still found by `search_mcp_tools` and loaded by their
   * first call (`resolveChatDeferredToolNames`). Code mode ignores it.
   */
  chatDisabledTools?: string[];
  /**
   * Global pause of agent triggers: no schedule or folder start while true.
   * `@`, Run now and test runs still work. Set through `setAgentsPaused`.
   */
  agentsPaused?: boolean;
  /**
   * The design system a design or chat project takes when nothing more specific
   * names one (id as the Design picker lists it: a pack system or a library
   * system). Absent = no default. Resolved by `cli/gui/design-folder-system.ts`.
   */
  defaultDesignSystem?: string;

  /** Optional Exa API key for higher rate limits. Implies exaEnabled. */
  exaApiKey?: string;

  /** Enable Exa neural search (mcp.exa.ai) without needing an API key. */
  exaEnabled: boolean;
  /** Background memory extraction after chat turns (ChatGPT-style auto memory). */
  autoMemoryEnabled: boolean;
  /**
   * Persistent memory in the general Mokun Chat space (Settings › Memory & search).
   * Projects and code workspaces always have memory; the general space only
   * after the user opts in — its own key, so `autoMemoryEnabled: true` already
   * stored there never turns it on unasked. Owner: `cli/gui/memory-feature-gate.ts`.
   */
  chatSpaceMemoryEnabled?: boolean;
  /** The one-time offer to turn that switch on was answered (either way); never user-facing. */
  chatSpaceMemoryOffered?: boolean;
  /**
   * Read-only memory links of a code workspace (its `.mokun/settings.json`):
   * absolute folders of other workspaces — or chat project ids — whose memories
   * this workspace may read. Without an entry a workspace reads only its own
   * memories; writes always stay in the writing workspace. Owner:
   * `cli/gui/memory-links.ts` (chat projects keep theirs in the manifest).
   */
  memoryLinks?: string[];
  /**
   * App-wide master switch for the on-device search models (Settings ›
   * Memory & search): EmbeddingGemma for memory recall and the document index, and
   * the Qwen3-Reranker (folder searches by default, every search with
   * `projectRerankerEnabled`). When false, retrieval stays lexical and neither
   * model is ever loaded — useful on 16GB Macs or remote-LLM-only setups.
   * Default true; the models stay cold until first real use.
   */
  semanticMemoryEnabled?: boolean;
  /** Web search backend when Exa is off. Default: duckduckgo (no API key). */
  searchBackend: "duckduckgo" | "brave" | "searxng";
  /** Brave Search API key — required when searchBackend is "brave". */
  braveApiKey: string;
  /** Self-hosted SearXNG base URL — required when searchBackend is "searxng". */
  searxngBaseUrl: string;
  /** Fetch engine for web_fetch. "auto" = static-first with escalation; "donsetch-first" = Chrome-true fetch without static attempt. */
  webFetchEngine: "auto" | "donsetch-first" | "donsetch" | "crawl4ai" | "static";
  /** Prefer the bundled donsetch consensus search (keyless, reranked) for web_search. */
  donsetchSearch: boolean;
  /**
   * Document index (Customize › Index): chat project documents and read-only
   * paths, every live chat's working folder (the general Mokun Chat space
   * included), and the repository in code mode.
   */
  projectKnowledgeEnabled: boolean;
  /**
   * Rerank every knowledge search with the bundled Qwen3-Reranker (per project).
   * Working-folder searches are reranked without it; needs `semanticMemoryEnabled`.
   */
  projectRerankerEnabled: boolean;

  // ── Project knowledge retrieval ───────────────────────────────────────────
  // ── Multi-provider support ────────────────────────────────────────────────
  /** Provider id the user chose; empty = not chosen yet (nothing is contacted). */
  provider?: string;
  /** Anthropic API key (for provider=anthropic). */
  anthropicApiKey?: string;
  /** Override Anthropic base URL (optional). */
  anthropicBaseUrl?: string;
  /** OpenRouter API key (for provider=openrouter). */
  openRouterApiKey?: string;
  /** Override OpenRouter base URL (optional). */
  openRouterBaseUrl?: string;
  /**
   * API keys of catalog providers (`ProviderMeta.keyedCredentials`), by
   * provider id. Secrets: Keychain / OS keyring only, redacted on disk (the
   * ids stay so the native layers know which keys to inject).
   */
  providerApiKeys?: Record<string, string>;
  /** Base URL overrides of catalog providers (region, plan), by provider id. */
  providerBaseUrls?: Record<string, string>;
  /**
   * OpenRouter upstream providers to use, in order (`anthropic, google-vertex`).
   * Set = pinned: no fallback to others, so a model is measured on one host.
   */
  openRouterProviderOrder?: string;
  /** OpenAI API key (for provider=openai). */
  openAiApiKey?: string;
  /** Azure OpenAI / Foundry API key (for provider=azure). */
  azureApiKey?: string;
  /** Azure resource endpoint (root or …/openai/v1). */
  azureEndpoint?: string;
  /** Comma/newline-separated Azure deployment names (model picker seed). */
  azureDeployments?: string;
  /** Google Gemini API key (for provider=gemini). */
  geminiApiKey?: string;
  /** DeepSeek API key (for provider=deepseek). */
  deepSeekApiKey?: string;
  /** Mistral API key (for provider=mistral). */
  mistralApiKey?: string;
  /** xAI API key (for provider=xai). */
  xAiApiKey?: string;
  /** Groq API key (for provider=groq). */
  groqApiKey?: string;
  /** Together AI API key (for provider=together). */
  togetherApiKey?: string;
  /** Fireworks AI API key (for provider=fireworks). */
  fireworksApiKey?: string;
  /** Ollama base URL (for provider=ollama). */
  ollamaBaseUrl?: string;
  /** LM Studio base URL (for provider=lmstudio). */
  lmStudioBaseUrl?: string;
  /** Custom provider base URL (for provider=custom). */
  customProviderBaseUrl?: string;
  /** Custom provider API key (for provider=custom). */
  customProviderApiKey?: string;
  /**
   * Extra OpenAI-compat endpoints besides the legacy `custom` card.
   * Wire id is `custom:<id>` (`id === "default"` stays `provider: "custom"`).
   * `apiKey` is in-memory / Keychain only — disk stores empty strings.
   */
  customProviders?: CustomProviderSlot[];
  /**
   * Models the chat picker may switch to. Checking a model in Providers
   * adds it here; the live `provider` + `defaultModel` only change from chat.
   */
  enabledModels?: EnabledProviderModel[];
  /**
   * Wire ids of the providers in the Providers list, in the order they were
   * added. The runtime maintains it on every save (`reconcileProviderOrder`);
   * a client may append a provider it just added, before the provider has a
   * key or a model, and never reorders.
   */
  providerOrder?: string[];
  /** When true, npm install/ci must include --ignore-scripts (supply-chain safety). */
  npmIgnoreScripts: boolean;
  /**
   * User opt-in for sub-agents. Off: `spawn_subagent` / `subagent_task` are not
   * on the code surface. Read once per session (tool-block stability).
   */
  subAgentsEnabled: boolean;
  /**
   * How many sub-agents may run at the same time (foreground + background).
   * Spawn count itself is uncapped — excess spawns queue behind this limit.
   */
  maxConcurrentSubAgents: number;
}

/** Named Custom OpenAI-compat slot (LibreChat-style extra endpoints). */
export interface CustomProviderSlot {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
}

/** One checked model in the cross-provider chat catalog. */
export interface EnabledProviderModel {
  provider: string;
  model: string;
  /**
   * Optional user overrides (`models/model-identity.ts`): the context window
   * and output cap this model is served with, and the catalog model a custom
   * name stands for. They win over catalogs; a smaller window the server
   * reports still caps the context.
   */
  contextTokens?: number;
  outputTokens?: number;
  ref?: string;
  /**
   * The name the user gave this model in the pickers. Display only: the model
   * stays identified by `provider` + `model`, so a renamed model is never
   * checked twice and still reaches its server under its own id.
   */
  label?: string;
}

/** Normalize legacy TUI theme ids and unknown values to Swift appearance modes. */
export function normalizeAppearanceThemeId(raw: unknown): AppearanceThemeId {
  if (raw === "system" || raw === "light" || raw === "dark") return raw;
  if (raw === "rosepinedawn" || raw === "kawaii" || raw === "pastel" || raw === "bubblegum") {
    return "light";
  }
  if (
    raw === "rosepine" ||
    raw === "dark" ||
    raw === "catppuccin" ||
    raw === "dracula" ||
    raw === "nord"
  ) {
    return "dark";
  }
  return "system";
}

/** The personalization fields as the prompt reads them — all present. */
export type PersonalizationSettings = Required<
  Pick<
    AppSettings,
    | "answerLength"
    | "answerTone"
    | "answerStructure"
    | "answerEmoji"
    | "answerLanguage"
    | "preferredName"
    | "aboutUser"
    | "responseInstructions"
  >
>;

/** Each default is today's behavior, so a user who skips changes no prompt byte. */
export const DEFAULT_PERSONALIZATION: PersonalizationSettings = {
  answerLength: "balanced",
  answerTone: "neutral",
  answerStructure: true,
  answerEmoji: false,
  answerLanguage: "auto",
  preferredName: "",
  aboutUser: "",
  responseInstructions: ""
};

/**
 * Practical cap for agent loop turns (no user-facing limit).
 * @provenance cap
 */
export const DEFAULT_AGENT_MAX_TURNS = 2000;

export const defaultSettings: AppSettings = {
  themeId: "system",
  maxContextTokens: DEFAULT_MAX_CONTEXT_TOKENS,
  autoDetectContextLength: true,
  autoRefreshModels: true,
  showTokenCounts: true,
  providerUrl: process.env.MOKUN_BASE_URL ?? "",
  providerApiKey: process.env.MOKUN_API_KEY ?? "lm-studio",
  provider: "",
  requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
  maxRetries: 2,
  safetyBufferPercent: 10,
  maxTurns: DEFAULT_AGENT_MAX_TURNS,
  // 20MB matches DEFAULT_IMAGE_BUDGET_POLICY; 5MB rejected normal phone photos.
  maxImageSizeMb: 20,
  defaultModel: "",
  subAgentModel: "",
  subAgentProvider: "",
  docSyncEnabled: false,
  docSyncTech: "",
  mcpEnabled: true,
  cavemanLevel: "off",
  ...DEFAULT_PERSONALIZATION,
  toonOutput: "off",
  toonDelimiter: "comma",
  sessionAutoSave: true,
  sessionPath: "",
  maxContextMessages: 30,
  skillsEnabled: true,
  chatThinkingMode: "auto",
  chatStreamRevealMode: "smooth",
  companionPetEnabled: false,
  mapLookupOnline: true,
  notificationLevel: "all",
  writeReviewMode: "off",
  browserDeveloperMode: false,
  browserSearchEngine: "duckduckgo",
  browserSearchEngineCustomUrl: "",
  designEverywhere: true,
  chatDisabledTools: [],
  exaEnabled: false,
  autoMemoryEnabled: true,
  chatSpaceMemoryEnabled: false,
  chatSpaceMemoryOffered: false,
  semanticMemoryEnabled: true,
  searchBackend: "duckduckgo",
  braveApiKey: "",
  searxngBaseUrl: "",
  webFetchEngine: "auto",
  donsetchSearch: false,
  allowedCommands: [
    "npm",
    "npx",
    "node",
    "yarn",
    "pnpm",
    "bun",
    "git",
    "gh",
    "ls",
    "cat",
    "echo",
    "pwd",
    "find",
    "grep",
    "head",
    "tail",
    "wc",
    "mkdir",
    "cp",
    "mv",
    "touch",
    "tsc",
    "eslint",
    "prettier",
    "cargo",
    "rustc",
    "python",
    "python3",
    "pip",
    "pip3",
    "go",
    "gofmt",
    "brew",
    "curl",
    "wget",
    "make",
    "cmake",
    "docker",
    "docker-compose",
    "swift",
    "swiftc",
    "ruby",
    "gem",
    "bundle",
    "java",
    "javac",
    "mvn",
    "gradle"
  ],
  shellAutoApprove: false,
  shellOsSandboxMode:
    process.platform === "darwin" || process.platform === "linux" || process.platform === "win32"
      ? "prefer"
      : "off",
  shellSandboxFullNetwork: false,
  shellSandboxLocalServers: true,
  shellSandboxDockerAccess: false,
  shellSandboxFilesystem: "workspace-write",
  modelReliabilityTierOverride: "auto",
  projectKnowledgeEnabled: true,
  projectRerankerEnabled: false,
  npmIgnoreScripts: false,
  subAgentsEnabled: false,
  maxConcurrentSubAgents: 2,
  customProviders: [],
  enabledModels: [],
  providerOrder: []
};

/**
 * Caveman levels compress only conversational prose. The shared scope keeps
 * what must stay exact or readable out of the compression (code and tool-written
 * content untouched, plain sentences where a fragment could hurt) and is
 * language-neutral because replies follow the user's language.
 */
export const CAVEMAN_RULES: Record<CavemanLevel, string> = {
  off: "",
  lite: "Lite: professional but tight. Keep full sentences; drop filler words, hedging and pleasantries.",
  full: "Full: terse, like a smart caveman. Drop articles, filler and pleasantries; fragments are fine; prefer short synonyms.",
  ultra:
    "Ultra: telegraph style. Drop articles and conjunctions, abbreviate common technical words in prose (DB, auth, config, req/res, fn, impl), use → for cause and effect, one word when one word is enough."
};

const CAVEMAN_SCOPE = [
  "Compress only your conversational prose, in whatever language you are replying in: drop that language's equivalents of articles and filler.",
  "Never compress: code, commands, paths, identifiers and quoted error text (keep them exact); file, document and artifact contents you write; commit messages and PR descriptions; any summary, extraction or fixed output format the app requests.",
  "Use clear full sentences for security warnings, before destructive or irreversible actions, for multi-step instructions where fragments could be misread, and when the user seems confused."
].join("\n");

export function getCavemanSystemPrompt(level: CavemanLevel): string {
  if (level === "off") return "";
  return `RESPONSE STYLE — ${CAVEMAN_RULES[level]}\n${CAVEMAN_SCOPE}`;
}
