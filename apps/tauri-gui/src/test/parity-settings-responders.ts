/** Scripted settings, provider and local-server responders for the parity boot. */

import type { ParityScripted } from "./parity-session-responders.js";

/** Swift 15-settings baseline: every role inherits the default provider. */
const PARITY_SETTINGS = {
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
  donsetchSearch: true,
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
    isActive: false,
    credentialFields: [
      { kind: "baseUrl", setting: "lmStudioBaseUrl", placeholder: "http://localhost:1234/v1" },
      {
        kind: "apiKey",
        setting: "map:providerApiKeys:lmstudio",
        placeholder: "…",
        secret: true,
        optional: true
      }
    ]
  },
  {
    id: "ollama",
    name: "Ollama",
    description: "Local runtime",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://localhost:11434/v1",
    docsUrl: "https://ollama.ai",
    isActive: false,
    credentialFields: [
      { kind: "baseUrl", setting: "ollamaBaseUrl", placeholder: "http://localhost:11434/v1" },
      {
        kind: "apiKey",
        setting: "map:providerApiKeys:ollama",
        placeholder: "…",
        secret: true,
        optional: true
      }
    ]
  },
  {
    id: "llamacpp",
    name: "llama.cpp",
    description: "Local server",
    isLocal: true,
    requiresApiKey: false,
    defaultBaseUrl: "http://127.0.0.1:8080/v1",
    keyedCredentials: true,
    isActive: false,
    credentialFields: [
      {
        kind: "baseUrl",
        setting: "map:providerBaseUrls:llamacpp",
        placeholder: "http://127.0.0.1:8080/v1"
      },
      {
        kind: "apiKey",
        setting: "map:providerApiKeys:llamacpp",
        placeholder: "…",
        secret: true,
        optional: true
      }
    ]
  },
  {
    id: "anthropic",
    name: "Anthropic",
    description: "Claude models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.anthropic.com",
    docsUrl: "https://console.anthropic.com/settings/keys",
    isActive: false,
    credentialFields: [
      { kind: "apiKey", setting: "anthropicApiKey", placeholder: "sk-ant-…", secret: true },
      {
        kind: "baseUrl",
        setting: "anthropicBaseUrl",
        placeholder: "https://api.anthropic.com",
        optional: true
      }
    ]
  },
  {
    id: "openai",
    name: "OpenAI",
    description: "GPT models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.openai.com/v1",
    isActive: false,
    credentialFields: [
      { kind: "apiKey", setting: "openAiApiKey", placeholder: "sk-…", secret: true }
    ]
  },
  {
    id: "azure",
    name: "Azure OpenAI",
    description: "Enterprise OpenAI",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "",
    isActive: false,
    credentialFields: [
      {
        kind: "endpoint",
        setting: "azureEndpoint",
        placeholder: "https://YOUR-RESOURCE.openai.azure.com"
      },
      { kind: "apiKey", setting: "azureApiKey", placeholder: "…", secret: true },
      {
        kind: "deployments",
        setting: "azureDeployments",
        placeholder: "gpt-4o-mini, my-coder=gpt-5.4"
      }
    ],
    providerNotice: "azure_deployment_names"
  },
  {
    id: "gemini",
    name: "Gemini",
    description: "Google models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    isActive: false,
    credentialFields: [
      { kind: "apiKey", setting: "geminiApiKey", placeholder: "AIza…", secret: true }
    ]
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    description: "DeepSeek models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.deepseek.com/v1",
    isActive: false,
    credentialFields: [
      { kind: "apiKey", setting: "deepSeekApiKey", placeholder: "sk-…", secret: true }
    ]
  },
  {
    id: "mistral",
    name: "Mistral AI",
    description: "Mistral models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.mistral.ai/v1",
    isActive: false,
    credentialFields: [{ kind: "apiKey", setting: "mistralApiKey", placeholder: "…", secret: true }]
  },
  {
    id: "xai",
    name: "xAI",
    description: "Grok models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.x.ai/v1",
    isActive: false,
    credentialFields: [{ kind: "apiKey", setting: "xAiApiKey", placeholder: "xai-…", secret: true }]
  },
  {
    id: "together",
    name: "Together AI",
    description: "Open models",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.together.xyz/v1",
    isActive: false,
    credentialFields: [
      { kind: "apiKey", setting: "togetherApiKey", placeholder: "…", secret: true }
    ]
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    description: "Fast inference",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://api.fireworks.ai/inference/v1",
    isActive: false,
    credentialFields: [
      { kind: "apiKey", setting: "fireworksApiKey", placeholder: "…", secret: true }
    ]
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    description: "Model router",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    isActive: false,
    credentialFields: [
      { kind: "apiKey", setting: "openRouterApiKey", placeholder: "sk-or-…", secret: true },
      {
        kind: "baseUrl",
        setting: "openRouterBaseUrl",
        placeholder: "https://openrouter.ai/api/v1",
        optional: true
      },
      {
        kind: "providerOrder",
        setting: "openRouterProviderOrder",
        placeholder: "anthropic, google-vertex",
        optional: true
      }
    ],
    providerNotice: "openrouter_provider_order"
  },
  {
    id: "custom",
    name: "Custom",
    description: "OpenAI-compatible endpoint",
    isLocal: false,
    requiresApiKey: false,
    defaultBaseUrl: "https://your-endpoint/v1",
    isActive: true,
    credentialFields: [
      { kind: "baseUrl", setting: "slot:custom:baseUrl", placeholder: "https://your-endpoint/v1" },
      {
        kind: "apiKey",
        setting: "slot:custom:apiKey",
        placeholder: "…",
        secret: true,
        optional: true
      }
    ]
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
  scripted.respondOk("patchSettings", () => ({ success: true }));
  scripted.respondOk("setModel", () => ({ success: true }));
  scripted.respondOk("listProviders", () => ({ providers: structuredClone(PARITY_PROVIDERS) }));
  scripted.respondOk("testConnection", () => ({ success: true, models: ["qwen-35b"] }));
  scripted.respondOk("discoverLocalServers", () => ({
    servers: structuredClone(PARITY_LOCAL_SERVERS)
  }));
}
