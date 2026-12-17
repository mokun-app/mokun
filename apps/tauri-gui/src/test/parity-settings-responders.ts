/** Scripted settings, provider and local-server responders for the parity boot. */

import type { ParityScripted } from "./parity-session-responders.js";

/** Swift 15-settings baseline: every role inherits the default provider. */
const PARITY_SETTINGS = {
  subAgentProvider: "",
  subAgentModel: "",
  provider: "custom",
  defaultModel: "/Volumes/Models/LLMs/unsloth/Qwen3.6-35B-A3B-GGUF/Qwen3.6-35B-A3B-Q8_0.gguf",
  enabledModels: [
    {
      provider: "custom",
      model: "/Volumes/Models/LLMs/unsloth/Qwen3.6-35B-A3B-GGUF/Qwen3.6-35B-A3B-Q8_0.gguf"
    }
  ],
  lmStudioBaseUrl: "http://127.0.0.1:1234/v1",
  /* Swift 10-providers: the Custom card shows the saved endpoint. */
  customProviders: [{ id: "default", name: "Custom", baseUrl: "http://127.0.0.1:1234/v1" }],
  writeReviewMode: "risky",
  browserDeveloperMode: false,
  browserSearchEngine: "duckduckgo",
  browserSearchEngineCustomUrl: "",
  maxTurns: 80,
  chatThinkingMode: "on",
  theme: "system",
  // Runtime `defaultSettings` scalars the settings panes render.
  maxContextMessages: 40,
  autoDetectContextLength: true,
  maxContextTokens: 131_072,
  safetyBufferPercent: 10,
  subAgentsEnabled: false,
  maxConcurrentSubAgents: 4,
  shellAutoApprove: false,
  shellOsSandboxMode: "prefer",
  shellSandboxFullNetwork: false,
  shellSandboxLocalServers: true,
  shellSandboxDockerAccess: false,
  shellSandboxFilesystem: "workspace-write",
  semanticMemoryEnabled: true,
  autoMemoryEnabled: true,
  chatSpaceMemoryEnabled: false,
  answerLength: "balanced",
  answerTone: "neutral",
  answerStructure: true,
  answerEmoji: false,
  answerLanguage: "auto",
  aboutUser: "",
  responseInstructions: "",
  projectKnowledgeEnabled: false,
  projectRerankerEnabled: false,
  exaEnabled: false,
  searchBackend: "duckduckgo",
  webFetchEngine: "auto",
  donsetchSearch: false,
  docSyncEnabled: false,
  mcpEnabled: true,
  skillsEnabled: true,
  sessionAutoSave: true,
  maxImageSizeMb: 20,
  requestTimeoutMs: 1_200_000,
  maxRetries: 2,
  cavemanLevel: "off",
  toonOutput: "off",
  toonDelimiter: "comma",
  npmIgnoreScripts: true,
  showTokenCounts: true,
  chatStreamRevealMode: "smooth"
};

const PARITY_PROVIDERS = [
  {
    id: "lmstudio",
    name: "LM Studio",
    description: "Local server",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://localhost:1234/v1",
    docsUrl: "https://lmstudio.ai",
    isActive: false
  },
  {
    id: "ollama",
    name: "Ollama",
    description: "Local runtime",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://localhost:11434/v1",
    docsUrl: "https://ollama.ai",
    isActive: false
  },
  {
    id: "llamacpp",
    name: "llama.cpp",
    description: "Local server",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://127.0.0.1:8080/v1",
    keyedCredentials: true,
    isActive: false
  },
  {
    id: "anthropic",
    name: "Anthropic",
    description: "Claude models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.anthropic.com",
    docsUrl: "https://console.anthropic.com/settings/keys",
    isActive: false
  },
  {
    id: "openai",
    name: "OpenAI",
    description: "GPT models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.openai.com/v1",
    isActive: false
  },
  {
    id: "azure",
    name: "Azure OpenAI",
    description: "Enterprise OpenAI",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "",
    isActive: false
  },
  {
    id: "gemini",
    name: "Gemini",
    description: "Google models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    isActive: false
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    description: "DeepSeek models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.deepseek.com/v1",
    isActive: false
  },
  {
    id: "mistral",
    name: "Mistral AI",
    description: "Mistral models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.mistral.ai/v1",
    isActive: false
  },
  {
    id: "xai",
    name: "xAI",
    description: "Grok models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.x.ai/v1",
    isActive: false
  },
  {
    id: "together",
    name: "Together AI",
    description: "Open models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.together.xyz/v1",
    isActive: false
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    description: "Fast inference",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.fireworks.ai/inference/v1",
    isActive: false
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    description: "Model router",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    isActive: false
  },
  {
    id: "custom",
    name: "Custom",
    description: "OpenAI-compatible endpoint",
    isLocal: false,
    requiresApiKey: false,
    defaultBaseUrl: "https://your-endpoint/v1",
    isActive: true
  }
];

/** First-run onboarding's local column: LM Studio runs with two models, Ollama is installed nowhere, and a vLLM answers on its port. */
const PARITY_LOCAL_SERVERS = [
  {
    kind: "lmstudio",
    name: "LM Studio",
    baseUrl: "http://localhost:1234/v1",
    always: true,
    status: "running",
    models: ["qwen-35b", "gemma-27b"],
    configuredProviderId: "lmstudio"
  },
  {
    kind: "ollama",
    name: "Ollama",
    baseUrl: "http://localhost:11434/v1",
    always: true,
    status: "not-running",
    models: []
  },
  {
    kind: "vllm",
    name: "vLLM",
    baseUrl: "http://127.0.0.1:8000/v1",
    always: false,
    status: "running",
    models: ["mistral-small-24b"],
    contextTokens: 32768
  }
];

export function registerSettingsResponders(scripted: ParityScripted): void {
  scripted.respondOk("getSettings", () => structuredClone(PARITY_SETTINGS));
  scripted.respondOk("updateSettings", () => ({ success: true }));
  scripted.respondOk("setModel", () => ({ success: true }));
  scripted.respondOk("listProviders", () => ({ providers: structuredClone(PARITY_PROVIDERS) }));
  scripted.respondOk("testConnection", () => ({ success: true, models: ["qwen-35b"] }));
  scripted.respondOk("discoverLocalServers", () => ({
    servers: structuredClone(PARITY_LOCAL_SERVERS)
  }));
}
