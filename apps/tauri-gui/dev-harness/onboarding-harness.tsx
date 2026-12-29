/**
 * Dev-only page for looking at first-run onboarding without a runtime: vite
 * dev serves `/dev-harness/onboarding.html`; the production build only takes
 * `index.html`, so this never ships. Query:
 * `step=welcome|model|bring|connect|you|terminal|ready` (or `view=settings-import`: the
 * Settings › Import data card, whose button opens the same chooser in a dialog), `theme=light|dark`,
 * `platform=windows|linux|macos` (the window controls and the wording of
 * "this computer"), `lang=<tag>` draws the UI in that language,
 * `engine=beside|suggested|downloading|none|looking` what Mokun's own engine offers on the
 * model step (`beside`: next to the running server; the others: no server runs). The view
 * fills the window, so open it in a 1000 × 680 viewport. Invented data: a
 * running LM Studio with one model, Ollama not running, 24 providers, a few
 * connectors with one connected; every action is a stub.
 */

import { createRoot } from "react-dom/client";
import type { ActiveToolCatalogView } from "../src/domain/active-tools.js";
import type { DesktopPlatform } from "../src/domain/capabilities.js";
import type { ImportDeps } from "../src/features/import/import-deps.js";
import type {
  McpActions,
  McpConnectorEntry,
  McpServerEntry
} from "../src/features/mcp/mcp-model.js";
import { ImportedAssistantsSettings } from "../src/features/import/ImportedAssistantsSettings.js";
import { OnboardingView } from "../src/features/onboarding/OnboardingView.js";
import type { OnboardingDeps } from "../src/features/onboarding/onboarding-deps.js";
import {
  ONBOARDING_STEPS,
  type OnboardingStep
} from "../src/features/onboarding/onboarding-steps.js";
import type { ProviderEntry } from "../src/features/providers/provider-catalog.js";
import type { LocalServer } from "../src/features/providers/local-servers.js";
import { StandaloneWindowChrome } from "../src/features/shell/StandaloneWindowChrome.js";
import {
  emptyLibrary,
  engineOff,
  makers,
  runningDownload
} from "../src/test/fixtures/local-models.js";
import type { LocalEngineStatus } from "../src/domain/local-engine.js";
import { setUiPlatform } from "../src/ui/ui-platform.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const lang = params.get("lang");
if (lang && params.get("uiLocale") !== lang) {
  // The UI language is fixed at import time (`i18n/ui-text.ts`), so a different one reloads.
  params.set("uiLocale", lang);
  window.location.replace(`${window.location.pathname}?${params.toString()}`);
}
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const platformParam = params.get("platform");
const platform: DesktopPlatform =
  platformParam === "linux" || platformParam === "macos" ? platformParam : "windows";
const stepParam = params.get("step");
const step: OnboardingStep =
  ONBOARDING_STEPS.find((candidate) => candidate === stepParam) ?? "welcome";

setUiPlatform(platform);
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;overflow:hidden;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const LM_STUDIO: LocalServer = {
  kind: "lmstudio",
  name: "LM Studio",
  baseUrl: "http://localhost:1234/v1",
  always: true,
  status: "running",
  models: ["qwen3.6-35b-a3b"],
  contextTokens: 131072
};
const OLLAMA: LocalServer = {
  kind: "ollama",
  name: "Ollama",
  baseUrl: "http://localhost:11434/v1",
  always: true,
  status: "not-running",
  models: []
};

const ENGINES: Readonly<Record<string, LocalEngineStatus>> = {
  beside: engineOff,
  suggested: engineOff,
  downloading: { ...engineOff, downloads: [runningDownload] },
  none: { ...engineOff, suggestions: { phase: "ready", complete: true } },
  looking: { ...engineOff, suggestions: { phase: "looking" } }
};
const engineParam = params.get("engine") ?? "";
const engine = ENGINES[engineParam] ?? null;
const serverRuns = engine === null || engineParam === "beside";

const provider = (id: string, name: string, description: string, extra = {}): ProviderEntry => ({
  id,
  name,
  description,
  isLocal: false,
  requiresApiKey: true,
  defaultBaseUrl: `https://api.${id}.example/v1`,
  isActive: false,
  keyedCredentials: true,
  ...extra
});
const OTHER_PROVIDERS = [
  "Anthropic",
  "OpenAI",
  "Gemini",
  "DeepSeek",
  "Mistral",
  "xAI",
  "Groq",
  "Together",
  "Fireworks",
  "Cerebras",
  "SambaNova",
  "DeepInfra",
  "Novita",
  "Nebius",
  "Moonshot",
  "Z.ai",
  "DashScope",
  "MiniMax",
  "Eden AI",
  "Azure OpenAI",
  "Perplexity",
  "Hugging Face"
];
const PROVIDERS: ProviderEntry[] = [
  provider("chatgpt", "ChatGPT", "Your Plus or Pro plan, no API key", {
    signIn: "chatgpt-plan",
    requiresApiKey: false
  }),
  provider("openrouter", "OpenRouter", "One key for hundreds of models"),
  ...OTHER_PROVIDERS.map((name) =>
    provider(name.toLowerCase().replace(/\W+/g, ""), name, "Models through its own API")
  ),
  {
    ...provider("lmstudio", "LM Studio", "Run models on this computer", {
      keyedCredentials: false
    }),
    isLocal: true,
    requiresApiKey: false,
    docsUrl: "https://lmstudio.example"
  },
  {
    ...provider("ollama", "Ollama", "Run models on this computer", { keyedCredentials: false }),
    isLocal: true,
    requiresApiKey: false,
    docsUrl: "https://ollama.example"
  }
];

const CONNECTORS: Array<[string, string, string]> = [
  ["github", "GitHub", "Issues, pull requests, code"],
  ["slack", "Slack", "Channels and messages"],
  ["notion", "Notion", "Pages and databases"],
  ["gdrive", "Google Drive", "Docs, Sheets, Slides"],
  ["linear", "Linear", "Issues and projects"],
  ["figma", "Figma", "Frames and comments"],
  ["asana", "Asana", "Tasks and projects"],
  ["jira", "Jira", "Tickets and boards"]
];
const urlOf = (id: string): string => `https://mcp.${id}.example/mcp`;
const connectors: McpConnectorEntry[] = CONNECTORS.map(([id, title, subtitle]) => ({
  id,
  name: id,
  title,
  subtitle,
  vendor: title,
  auth: "oauth",
  kind: "remote",
  json: JSON.stringify({ mcpServers: { [id]: { url: urlOf(id) } } }),
  installed: id === "github"
}));
const servers: McpServerEntry[] = [
  { name: "github", transport: "http", url: urlOf("github"), enabled: true, bundled: false }
];
const mcp = {
  list: async () => servers,
  connectors: async () => connectors,
  addJson: async () => true,
  probe: undefined
} as unknown as McpActions;

const tool = (name: string) => ({ name, tokens: 900, defaultDeferred: false, active: true });
const catalog: ActiveToolCatalogView = {
  groups: [],
  onboarding: [
    { id: "word", label: "Word", tools: [tool("make_doc"), tool("edit_doc")] },
    { id: "spreadsheets", label: "Excel", tools: [tool("make_sheet")] },
    { id: "presentations", label: "PowerPoint", tools: [tool("make_deck")] },
    { id: "office_edits", label: "Edit Office files", tools: [tool("patch_office")] },
    { id: "whiteboards", label: "Whiteboards", tools: [tool("draw_board")] },
    { id: "browser", label: "Browser control", tools: [tool("drive_browser")] }
  ]
};

const record: Record<string, unknown> = {
  preferredName: "Mara",
  answerLength: "balanced",
  answerTone: "warm",
  aboutUser: "I run a small bakery and write in German and English.",
  chatDisabledTools: ["patch_office", "drive_browser"]
};
const settings = {
  load: async () => ({ ...record }),
  save: async () => undefined
};

const importDeps: ImportDeps = {
  previewPaste: async () => ({ kind: "cancelled" }),
  pick: async () => ({ kind: "cancelled" }),
  drop: { watch: () => () => undefined, read: async () => ({ kind: "cancelled" }) },
  commit: async () => ({ kind: "refused", error: "" }),
  context: async () => ({
    model: {
      provider: "lmstudio",
      providerName: "LM Studio",
      model: "qwen3.6-35b-a3b",
      local: true
    },
    chatSpaceMemory: false
  }),
  openUrl: () => undefined,
  forget: () => undefined
};

const deps: OnboardingDeps = {
  providers: {
    list: async () => PROVIDERS,
    test: async () => ({ ok: true, message: "" }),
    getModels: async () => ({ ok: true, models: [] }),
    discoverLocalServers: async () => [
      serverRuns ? LM_STUDIO : { ...LM_STUDIO, status: "not-running", models: [] },
      OLLAMA
    ],
    localModels: {
      library: async () => emptyLibrary,
      makers: async () => makers,
      suggest: async () => undefined
    }
  } as unknown as OnboardingDeps["providers"],
  mcp,
  settings,
  setup: {
    settings,
    providers: {
      test: async () => ({ ok: true, message: "" }),
      getModels: async () => ({ ok: true, models: [] })
    },
    credentials: null,
    syncToRuntime: async () => undefined,
    chooseModel: async () => true
  } as unknown as OnboardingDeps["setup"],
  loadToolCatalog: async () => catalog,
  terminalCommandInstalled: async () => params.get("command") !== "missing",
  import: importDeps,
  openUrl: () => undefined
};

/** What the earlier steps picked, for the summary on the last one. */
const CONFIGURED = {
  model: { provider: "lmstudio", model: "qwen3.6-35b-a3b", providerName: "LM Studio" },
  connectors: ["GitHub"],
  brought: {
    apps: ["chatgpt" as const],
    profile: false,
    memories: 214,
    projects: 3,
    chats: 0,
    learningChats: 0
  }
};

const root = createRoot(document.getElementById("root") as HTMLElement);
if (params.get("view") === "settings-import") {
  root.render(
    <div
      style={{ width: 640, margin: "48px auto", display: "flex", flexDirection: "column", gap: 16 }}
    >
      <ImportedAssistantsSettings
        mode={mode}
        deps={importDeps}
        manage={{
          status: async () => ({ batches: [] }),
          undo: async () => ({ success: true, removed: { memories: 0, chats: 0, projects: 0 } })
        }}
      />
    </div>
  );
} else {
  root.render(
    <>
      <StandaloneWindowChrome mode={mode} platform={platform} fixedSize />
      <OnboardingView
        mode={mode}
        deps={deps}
        initialStep={step}
        localEngine={engine}
        {...(step === "ready" ? { initialPicks: CONFIGURED } : {})}
        onFinish={() => undefined}
      />
    </>
  );
}
