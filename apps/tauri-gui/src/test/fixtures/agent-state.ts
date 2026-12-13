/**
 * Decoded IPC fixtures for deterministic tests.
 *
 * Shapes mirror the runtime wire (`createStateSnapshot` /
 * `lightweightPatch` field names) as observed in
 * `packages/runtime/src/ipc/state-broadcaster.ts`. They are hand-maintained
 * stand-ins until a capture script records real `gui-server` payloads —
 * regenerate from a live session before visual-parity baselines, and keep
 * every row passing `domain/presentation.ts` readers.
 */
import { withGroups } from "./turn-groups.js";

export interface FixtureSnapshot {
  runtimeInstanceId: string;
  sessionId: string;
  messages: Array<Record<string, unknown>>;
  transcriptOlderAvailable: boolean;
  generating: boolean;
  streamingText: string | null;
  streamingReasoning: string | null;
  liveTurnPresentation: Record<string, unknown> | null;
  /** Runtime FIFO `ComposerQueueItem[]` (always present; empty = nothing queued). */
  composerQueue: Array<Record<string, unknown>>;
  /** Session approval mode (always present on the wire; default `accept-edits`). */
  approvalMode: "ask" | "accept-edits" | "full-auto" | "plan";
  [key: string]: unknown;
}

/** One runtime `ComposerQueueItem` row. */
export function composerQueueItem(
  id: string,
  text: string,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return { id, text, queuedAt: 1700000000000, steerable: true, ...extra };
}

function message(
  id: string,
  order: number,
  role: string,
  text: string,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return { id, order, role, text, createdAt: 1700000000000 + order * 1000, ...extra };
}

/**
 * Runtime `buildChatToolCatalog` rows (labels/summaries from
 * `chat-tool-surface.ts`, group sizes as of 2026-09). Tool names are
 * placeholders; only the count renders.
 */
const CHAT_TOOL_CATALOG_FIXTURE = (
  [
    ["files", "Files", "Read, search and edit workspace files, project knowledge and skills", 27],
    ["web", "Web", "Search the web, read pages, deep research, downloads and monitors", 6],
    ["artifacts", "Artifacts", "HTML pages, dashboards, planners, trackers and whiteboards", 18],
    ["word", "Word", "Word documents (.docx)", 2],
    ["spreadsheets", "Excel", "Excel workbooks (.xlsx), including edits to uploaded files", 1],
    ["presentations", "PowerPoint", "PowerPoint decks (.pptx)", 1],
    ["analysis", "Data analysis", "Sandboxed Python/pandas analysis of tables and attachments", 1],
    ["tasks", "Tasks", "A visible task list for multi-step work", 1],
    ["code", "Shell & Verify", "Run shell commands and smoke-test pages in a browser", 5]
  ] as const
).map(([id, label, summary, count]) => ({
  id,
  label,
  summary,
  toolNames: Array.from({ length: count }, (_, index) => `${id}_tool_${index + 1}`)
}));

const WORKSPACE_FIXTURE = {
  workspaceRoot: "/Users/dev/Developer/raytracing",
  workspaceSummary: "10 on disk · 1 planned",
  providerHealth: "healthy",
  contextTokens: 0,
  maxContextTokens: 65_536,
  mcpConnected: 7,
  mcpTotal: 8,
  // Live MCP diagnostics for the composer picker status lines (Swift 37 reference).
  toolDiagnostics: {
    mcpConnectedServerNames: ["activitypub", "fetch", "filesystem", "plausible"],
    mcpConfiguredServerNames: [],
    mcpMissingServerNames: [],
    mcpServerCatalog: [
      { serverId: "activitypub", toolCount: 9, loaded: true },
      { serverId: "fetch", toolCount: 6, loaded: true },
      { serverId: "filesystem", toolCount: 2, loaded: true },
      { serverId: "plausible", toolCount: 8, loaded: true }
    ],
    mcpServers: [],
    // Chat profile only on the real wire; the composer gates it by surface.
    chatToolCatalog: CHAT_TOOL_CATALOG_FIXTURE
  },
  activeModel: "/Volumes/Models/LLMs/unsloth/Qwen3.6-35B-A3B-GGUF/Qwen3.6-35B-A3B-Q8_0.gguf",
  availableModels: ["/Volumes/Models/LLMs/unsloth/Qwen3.6-35B-A3B-GGUF/Qwen3.6-35B-A3B-Q8_0.gguf"]
} as const;

export function emptySessionSnapshot(sessionId = "s-new"): FixtureSnapshot {
  return {
    runtimeInstanceId: "rt-fixture",
    sessionId,
    messages: [],
    transcriptOlderAvailable: false,
    generating: false,
    streamingText: null,
    streamingReasoning: null,
    liveTurnPresentation: null,
    composerQueue: [],
    approvalMode: "accept-edits",
    ...WORKSPACE_FIXTURE
  };
}

export function toolStep(
  id: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: "Read",
    summary: "auth.ts",
    icon: "read",
    ...overrides
  };
}

/** Populated transcript: question, tool row, cited answer with a finished rail. */
export function populatedSessionSnapshot(sessionId = "s-populated"): FixtureSnapshot {
  return {
    runtimeInstanceId: "rt-fixture",
    sessionId,
    messages: [
      message("u1", 1, "user", "Where is auth handled?"),
      message("t-row-1", 2, "tool", "auth.ts contents", {
        toolName: "workspace_read",
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "Read",
          summary: "auth.ts",
          icon: "read"
        }
      }),
      message("a1", 3, "assistant", "Auth lives in src/auth.ts.", {
        citations: [{ url: "https://example.com/auth-docs", title: "Auth docs" }],
        turnPresentation: withGroups({
          turnId: "turn-1",
          startedAt: 1700000002000,
          collapseSummary: "Read 1 file",
          steps: [toolStep("s1")]
        })
      })
    ],
    transcriptOlderAvailable: false,
    generating: false,
    streamingText: null,
    streamingReasoning: null,
    liveTurnPresentation: null,
    composerQueue: [],
    approvalMode: "accept-edits",
    ...WORKSPACE_FIXTURE
  };
}

/** Live rail: thinking + running tool, mid-generation. */
export function liveTurnSnapshot(): Record<string, unknown> {
  return withGroups({
    turnId: "turn-live",
    startedAt: 1700000009000,
    steps: [
      {
        id: "ls-think",
        kind: "thinking",
        phase: "completed",
        title: "Thought",
        summary: "Checking the auth module",
        icon: "tool"
      },
      {
        id: "ls-tool",
        kind: "tool",
        phase: "running",
        title: "Searching auth",
        summary: "Searching auth",
        icon: "search"
      }
    ]
  });
}

/** Swift 34/35 projects reference: one uploaded CSV (332 KB) in the chat. */
export function projectsUpload(): Record<string, unknown> {
  return {
    id: "doc-csv-1",
    filename: "Umsatzanzeige_DE00000000000000000000_20260903.csv",
    originalPath:
      "/Users/dev/Library/Application Support/mokun/Chat Workspace/uploads/beispiel-umsaetze/Umsatzanzeige_DE00000000000000000000_20260903.csv",
    sourceBytes: 340_000
  };
}

/** Populated transcript variant carrying the projects-reference CSV upload. */
export function projectsSessionSnapshot(sessionId = "s-populated"): FixtureSnapshot {
  const base = populatedSessionSnapshot(sessionId);
  return {
    ...base,
    messages: [
      {
        id: "u-upload-1",
        order: 0.5,
        role: "user",
        text: "Bitte erstell mir ein einfaches dashboard das im…",
        createdAt: 1700000000500,
        documentAttachments: [projectsUpload()]
      },
      ...base.messages
    ]
  };
}

/**
 * Swift 33/48/49 chat-surface reference: German (fictional) account-statement analysis
 * answer (table, `*Stand` note, rules, `##` sections, bold-lead bullets,
 * numbered findings). Timestamps are local wall-clock so the footer reads
 * `08.09.26 06:11 · 6m 30s` in any capture timezone.
 */
export const CHAT_TRANSCRIPT_ANSWER = [
  "Ich habe die Beispiel-Umsätze vom 01.10.2025 bis 03.09.2026 ausgewertet (120 Buchungen, fiktive Daten).",
  "",
  "## Monatsübersicht",
  "",
  "| Monat | Einnahmen | Ausgaben | Saldo (Start → Ende) |",
  "|---|---|---|---|",
  "| `10/2025` | `2.500` | `2.300` | `1.000 → 1.200` |",
  "| `11/2025` | `2.500` | `2.400` | `1.200 → 1.300` |",
  "| `12/2025` | `3.000` | `2.900` | `1.300 → 1.400` |",
  "| `01/2026` | `2.500` | `2.200` | `1.400 → 1.700` |",
  "| `02/2026` | `2.500` | `2.300` | `1.700 → 1.900` |",
  "| `03/2026` | `2.500` | `2.400` | `1.900 → 2.000` |",
  "| `04/2026` | `2.500` | `2.100` | `2.000 → 2.400` |",
  "| `05/2026` | `2.500` | `2.600` | `2.400 → 2.300` |",
  "| `06/2026` | `4.000` | `2.500` | `2.300 → 3.800` |",
  "| `07/2026` | `2.500` | `3.300` | `3.800 → 3.000` |",
  "| `08/2026` | `2.500` | `3.000` | `3.000 → 2.500` |",
  "| `09/2026` | `100` | `1.600` | `2.500 → 1.000` |",
  "",
  "*Stand 03.09.2026",
  "",
  "---",
  "",
  "## Saldo-Verlauf",
  "",
  "- **Höchster Saldo:** 3.800 EUR (im Verlauf)",
  "- **Niedrigster Saldo:** 950,00 EUR (12.11.2025)",
  "- **Median-Saldo:** 1.900 EUR",
  "- **Aktueller Saldo:** 1.000,00 EUR",
  "",
  "---",
  "",
  "## Fazit & Beobachtungen",
  "",
  "1. **Einkommen ist stabil** – die Beispiel GmbH zahlt regelmäßig ~2.500 EUR/Monat.",
  "2. **Miete ist der größte feste Posten** mit 900 EUR/mo., dazu Nebenkosten (~100–150 EUR/mo.).",
  "3. **Ratenkredit** ist ein auffälliger Posten – drei Zahlungen in 2025/26 (insg. ~1.500 EUR). Eine Sondertilgung könnte Zinsen sparen.",
  "4. **Reisekosten** liegen bei ~1.200 EUR (Bahn, Hotel) – ein bewusster Posten, aber ein großer Hebel im Budget.",
  "5. **Lebensmittel sind moderat** (~250–300 EUR/mo.), verteilt auf mehrere Supermärkte.",
  "6. **Software-Abos** kosten ~30–50 EUR/mo. – vertretbar, aber einmal im Jahr prüfenswert.",
  "7. **Sparplan** läuft gut als automatisches Sparprogramm – 300 EUR in einem Jahr sind ein solider Start.",
  "8. **Saldo liegt aktuell bei 1.000 EUR** – niedriger als im Sommer nach einem Monat mit 1.600 EUR Ausgaben und nur 100 EUR Einnahmen (noch kein Septembereingang). Sollte sich nach dem nächsten Zahlungseingang wieder erholen."
].join("\n");

export function chatTranscriptSessionSnapshot(sessionId = "s-populated"): FixtureSnapshot {
  const answeredAt = new Date(2026, 8, 8, 6, 11, 0).getTime();
  const askedAt = answeredAt - 390_000;
  return {
    ...emptySessionSnapshot(sessionId),
    messages: [
      {
        id: "u-kontoumsaetze",
        order: 1,
        role: "user",
        text: "analysiere diese kontoumsätze",
        createdAt: askedAt,
        documentAttachments: [projectsUpload()]
      },
      {
        id: "a-kontoumsaetze",
        order: 2,
        role: "assistant",
        text: CHAT_TRANSCRIPT_ANSWER,
        createdAt: answeredAt,
        turnPresentation: withGroups({
          turnId: "turn-kontoumsaetze",
          startedAt: askedAt + 1_000,
          collapseSummary: "Read 1 file",
          steps: [
            toolStep("s-read-csv", {
              title: "Read",
              summary: "Umsatzanzeige_DE00000000000000000000_20260903.csv"
            })
          ]
        })
      }
    ]
  };
}

/** Tool row that wrote a deliverable (presentation `targetPath`). */
function deliverable(id: string, order: number, path: string): Record<string, unknown> {
  return message(id, order, "tool", `wrote ${path}`, {
    toolName: "create_artifact",
    presentation: {
      kind: "tool",
      phase: "completed",
      title: `Create ${path}`,
      summary: `Create ${path}`,
      icon: "write",
      targetPath: path
    }
  });
}

/**
 * Chat Overview capture (`?fixture=overview`): a live plan, created /
 * skill / uploaded files and cited web sources.
 */
export function chatOverviewSessionSnapshot(sessionId = "s-populated"): FixtureSnapshot {
  const base = projectsSessionSnapshot(sessionId);
  const site = (host: string, title: string) => ({ url: `https://${host}/`, title });
  return {
    ...base,
    generating: true,
    todos: [
      { id: "p1", content: "Research competitor pricing", status: "completed" },
      { id: "p2", content: "Collect the Q3 revenue numbers", status: "completed" },
      { id: "p3", content: "Build the comparison dashboard", status: "in_progress" },
      { id: "p4", content: "Summarize findings for the team", status: "pending" },
      { id: "p5", content: "Draft slide deck", status: "cancelled" }
    ],
    messages: [
      ...base.messages,
      message("t-web", 20, "tool", "search results", {
        toolName: "web_search",
        citations: [
          site("www.nytimes.com", "Pricing wars heat up across SaaS"),
          site("techcrunch.com", "The state of developer tools in 2026"),
          site("en.wikipedia.org", "Software as a service"),
          site("www.bloomberg.com", "Quarterly revenue outlook"),
          site("github.com", "mokun/mokun: local-first agent"),
          site("news.ycombinator.com", "Ask HN: What do you pay for dev tools?"),
          site("stripe.com", "Pricing & fees"),
          site("arxiv.org", "Scaling laws for small local models")
        ]
      }),
      deliverable("t-dash", 21, "artifacts/pricing-dashboard.html"),
      deliverable("t-report", 22, "artifacts/q3-summary-report.pdf"),
      deliverable("t-deck", 23, "artifacts/findings.pptx"),
      deliverable("t-skill", 24, "skill_output/revenue-by-region.csv"),
      message("a-overview", 25, "assistant", "The dashboard is ready in the Canvas.")
    ]
  };
}
