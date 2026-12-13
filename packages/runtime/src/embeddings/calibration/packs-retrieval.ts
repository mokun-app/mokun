/**
 * Labeled calibration packs for the retrieval-shaped embedding gates: memory recall / dedup / related band
 * (`memory-embedding-service.ts`), repo-context file boost
 * (`repo-context-map/semantic-rank.ts`) and session-history search
 * (`session-search.ts`).
 *
 * Rows with `ho: true` are HELD OUT (see `packs-intent.ts`). Written
 * before any score was looked at.
 */

export const MEMORY_DOCS: readonly { id: string; text: string }[] = [
  { id: "m1", text: "User prefers TypeScript with strict mode and no default exports." },
  { id: "m2", text: "The user's dog is called Bruno and is a Labrador." },
  { id: "m3", text: "Deploys go to Fly.io; the production app is named mokun-api." },
  { id: "m4", text: "Der Nutzer wohnt in München und arbeitet remote." },
  { id: "m5", text: "Use pnpm, never npm, in the web project." },
  { id: "m6", text: "The user is allergic to peanuts." },
  { id: "m7", text: "Weekly report is due every Friday at 4 pm to Anna." },
  { id: "m8", text: "Der Nutzer trinkt seinen Kaffee schwarz ohne Zucker." },
  { id: "m9", text: "The staging database is Postgres 16 on Neon." },
  { id: "m10", text: "User's favorite football club is FC Barcelona." },
  { id: "m11", text: "Answers should be short and in German unless asked otherwise." },
  { id: "m12", text: "The user's daughter starts school in September." },
  { id: "m13", text: "API keys live in 1Password, vault 'Engineering'." },
  { id: "m14", text: "Der Steuerberater heißt Herr Krüger, Termin jährlich im März." },
  { id: "m15", text: "User runs a local Qwen model on an M4 Pro with 64 GB RAM." },
  { id: "m16", text: "Tabs, not spaces, in the Go service." }
];

export const MEMORY_QUERIES: readonly { query: string; relevant: string[]; ho?: boolean }[] = [
  { query: "Which package manager should I use for the web app?", relevant: ["m5"] },
  { query: "Wie heißt mein Hund?", relevant: ["m2"] },
  { query: "where do we deploy production", relevant: ["m3"] },
  { query: "Can I order a satay dish for the user?", relevant: ["m6"] },
  { query: "When is the weekly report due?", relevant: ["m7"] },
  { query: "Welche Datenbank nutzt Staging?", relevant: ["m9"] },
  { query: "how should I format code in the Go service", relevant: ["m16"] },
  { query: "Where are the API keys stored?", relevant: ["m13"] },
  { query: "Wer ist mein Steuerberater?", relevant: ["m14"], ho: true },
  { query: "In welcher Sprache soll ich antworten?", relevant: ["m11"], ho: true },
  { query: "What hardware do I run local models on?", relevant: ["m15"], ho: true },
  { query: "Wie trinke ich meinen Kaffee?", relevant: ["m8"], ho: true },
  { query: "Toukane", relevant: [] },
  { query: "What is the capital of Australia?", relevant: [] },
  { query: "Erkläre mir Quantenverschränkung", relevant: [] },
  { query: "write a haiku about autumn", relevant: [] },
  { query: "Wie spät ist es in Tokio?", relevant: [], ho: true },
  { query: "convert 30 miles to kilometers", relevant: [], ho: true }
];

/** Memory pairs: `dup` = same fact re-worded, `related` = same subject, different/contradicting fact, `distinct` = different facts. */
export const MEMORY_PAIRS: readonly {
  a: string;
  b: string;
  rel: "dup" | "related" | "distinct";
  ho?: boolean;
}[] = [
  {
    a: "User prefers pnpm over npm.",
    b: "Always use pnpm instead of npm for this user.",
    rel: "dup"
  },
  { a: "The user's dog is called Bruno.", b: "Bruno is the name of the user's dog.", rel: "dup" },
  { a: "Der Nutzer wohnt in München.", b: "Wohnort des Nutzers: München.", rel: "dup" },
  {
    a: "Weekly report is due Friday 4 pm.",
    b: "The weekly report has to be in by 4 pm every Friday.",
    rel: "dup"
  },
  {
    a: "Staging runs Postgres 16.",
    b: "The staging database is PostgreSQL version 16.",
    rel: "dup",
    ho: true
  },
  {
    a: "Answers in German, short.",
    b: "Keep replies brief and write them in German.",
    rel: "dup",
    ho: true
  },
  { a: "User prefers pnpm over npm.", b: "User switched the web project to yarn.", rel: "related" },
  {
    a: "The user's dog is called Bruno.",
    b: "The user's dog is a Labrador puppy.",
    rel: "related"
  },
  {
    a: "Der Nutzer wohnt in München.",
    b: "Der Nutzer ist nach Hamburg umgezogen.",
    rel: "related"
  },
  {
    a: "Weekly report is due Friday 4 pm.",
    b: "The weekly report moved to Monday mornings.",
    rel: "related"
  },
  {
    a: "Staging runs Postgres 16.",
    b: "Staging was migrated to MySQL 8.",
    rel: "related",
    ho: true
  },
  {
    a: "Answers in German, short.",
    b: "The user now wants detailed answers in English.",
    rel: "related",
    ho: true
  },
  { a: "User prefers pnpm over npm.", b: "The user's dog is called Bruno.", rel: "distinct" },
  { a: "Der Nutzer wohnt in München.", b: "API keys live in 1Password.", rel: "distinct" },
  {
    a: "Weekly report is due Friday 4 pm.",
    b: "The user is allergic to peanuts.",
    rel: "distinct"
  },
  {
    a: "Staging runs Postgres 16.",
    b: "User's favorite football club is FC Barcelona.",
    rel: "distinct"
  },
  {
    a: "Tabs, not spaces, in the Go service.",
    b: "The user's daughter starts school in September.",
    rel: "distinct",
    ho: true
  },
  {
    a: "User runs a local Qwen model on an M4 Pro.",
    b: "Der Steuerberater heißt Herr Krüger.",
    rel: "distinct",
    ho: true
  }
];

/** Real files of this repo (paths under packages/runtime/src) as repo-context candidates. */
export const REPO_FILES: readonly string[] = [
  "memory/memory-store.ts",
  "memory/memory-embedding-service.ts",
  "embeddings/local-embedding-provider.ts",
  "embeddings/contrastive-match.ts",
  "tools/web-search.ts",
  "tools/definitions/handlers/deep-research-handler.ts",
  "tools/document-writer.ts",
  "tools/presentation-spec-normalizer.ts",
  "tools/workspace-scan-utils.ts",
  "tools/whiteboard-render.ts",
  "tools/shell-safety-policy.ts",
  "permissions/policy-engine.ts",
  "permissions/permission-rules.ts",
  "mcp/mcp-client.ts",
  "mcp/mcp-oauth-store.ts",
  "agent/orchestrator/history-prefix-guard.ts",
  "agent/orchestrator/prompt-compaction-policy.ts",
  "agent/orchestrator/context-bridge.ts",
  "agent/sub-agent/sub-agent-executor.ts",
  "agent/session-restore.ts",
  "agent/commands.ts",
  "tools/document/ocr/ppocr.ts",
  "tools/document/extract-artifact.ts",
  "tools/chart/chart-svg.ts",
  "tools/office-edit/edit-document.ts",
  "checkpoints/checkpoint-materialize.ts",
  "hooks/project-hooks.ts",
  "skills/injector.ts",
  "tools/browser-pane/browser-pane-ad-block.ts",
  "chat/incognito-sessions.ts",
  "tools/run-analysis-kernel.ts",
  "agent/qa-gate.ts",
  "attachments/attachment-registry.ts",
  "tools/xlsx-formula-eval.ts",
  "provider/hosted-transport-policy.ts",
  "tools/definitions/handlers/shell/shell-task-manager.ts"
];

export const REPO_QUERIES: readonly { query: string; relevant: string[]; ho?: boolean }[] = [
  {
    query: "memories are saved twice, fix the dedup when storing a memory",
    relevant: ["memory/memory-store.ts", "memory/memory-embedding-service.ts"]
  },
  { query: "the OCR returns garbage for scanned PDFs", relevant: ["tools/document/ocr/ppocr.ts"] },
  {
    query: "dangerous shell commands like rm -rf should ask for permission",
    relevant: ["tools/shell-safety-policy.ts", "permissions/policy-engine.ts"]
  },
  { query: "MCP OAuth tokens are lost after restart", relevant: ["mcp/mcp-oauth-store.ts"] },
  {
    query: "compaction drops too much of the conversation history",
    relevant: [
      "agent/orchestrator/prompt-compaction-policy.ts",
      "agent/orchestrator/context-bridge.ts"
    ]
  },
  { query: "the bar chart axis labels overlap in the SVG", relevant: ["tools/chart/chart-svg.ts"] },
  {
    query: "sub-agents should run in their own git worktree",
    relevant: ["agent/sub-agent/sub-agent-executor.ts"]
  },
  { query: "add a new slash command to clear the chat", relevant: ["agent/commands.ts"] },
  {
    query: "Excel formulas show stale cached values after editing",
    relevant: ["tools/xlsx-formula-eval.ts"]
  },
  {
    query: "retry hosted API requests on 429 with backoff",
    relevant: ["provider/hosted-transport-policy.ts"],
    ho: true
  },
  {
    query: "incognito chats are still written to disk",
    relevant: ["chat/incognito-sessions.ts"],
    ho: true
  },
  {
    query: "ads still show in the built-in browser",
    relevant: ["tools/browser-pane/browser-pane-ad-block.ts"],
    ho: true
  },
  {
    query: "the python analysis kernel restarts on every call",
    relevant: ["tools/run-analysis-kernel.ts"],
    ho: true
  },
  {
    query: "uploaded attachments disappear when resuming a chat",
    relevant: ["attachments/attachment-registry.ts", "agent/session-restore.ts"],
    ho: true
  },
  {
    query: "Word edits break the table of contents",
    relevant: ["tools/office-edit/edit-document.ts"],
    ho: true
  },
  {
    query: "deep research reports cite the wrong sources",
    relevant: ["tools/definitions/handlers/deep-research-handler.ts"],
    ho: true
  }
];

/** Chat-history chunks (as `chunkMessages` produces them) for session search. */
export const SESSION_CHUNKS: readonly { id: string; text: string }[] = [
  {
    id: "s1",
    text: "Kannst du mir helfen, die Steuererklärung 2025 vorzubereiten? Ich habe Belege für Homeoffice und Fahrtkosten."
  },
  {
    id: "s2",
    text: "The Docker build fails with 'no space left on device' on the CI runner; we pruned images and set a cache limit."
  },
  {
    id: "s3",
    text: "Plan for the Lisbon trip in May: flights booked, hotel in Alfama, day trip to Sintra on Thursday."
  },
  {
    id: "s4",
    text: "Wir haben das Login auf OAuth mit Google umgestellt und die Session-Cookies auf SameSite=Lax gesetzt."
  },
  {
    id: "s5",
    text: "Recipe ideas for a vegetarian dinner party: mushroom risotto, burrata salad, lemon tart."
  },
  {
    id: "s6",
    text: "Benchmark results: the 35B model decodes at 35 tok/s with 160k context on the M4 Pro."
  },
  {
    id: "s7",
    text: "Bewerbungsschreiben für die Stelle als Data Engineer bei der Nordtel überarbeitet."
  },
  {
    id: "s8",
    text: "We migrated the staging database from MySQL to Postgres and rewrote the JSON queries."
  },
  {
    id: "s9",
    text: "Gartenplanung: Hochbeet für Tomaten und Kräuter, Bewässerung mit Tropfschlauch."
  },
  {
    id: "s10",
    text: "Explained the difference between React server components and client components with examples."
  },
  {
    id: "s11",
    text: "Kündigung des Fitnessstudio-Vertrags formuliert, Frist drei Monate zum Quartalsende."
  },
  {
    id: "s12",
    text: "Debugged the flaky websocket reconnect: the heartbeat timer was never cleared on close."
  }
];

export const SESSION_QUERIES: readonly { query: string; relevant: string[]; ho?: boolean }[] = [
  { query: "Steuererklärung Homeoffice Belege", relevant: ["s1"] },
  { query: "CI runner out of disk space docker", relevant: ["s2"] },
  { query: "Lissabon Reise Hotel", relevant: ["s3"] },
  { query: "google oauth login cookies", relevant: ["s4"] },
  { query: "vegetarian dinner menu ideas", relevant: ["s5"] },
  { query: "postgres migration from mysql", relevant: ["s8"] },
  { query: "Fitnessstudio Vertrag kündigen", relevant: ["s11"], ho: true },
  { query: "websocket reconnect heartbeat bug", relevant: ["s12"], ho: true },
  { query: "Bewerbung Data Engineer", relevant: ["s7"], ho: true },
  { query: "tokens per second local model benchmark", relevant: ["s6"], ho: true },
  { query: "kubernetes ingress certificate renewal", relevant: [] },
  { query: "Hochzeitsrede für meinen Bruder", relevant: [] },
  { query: "quarterly revenue forecast spreadsheet", relevant: [], ho: true },
  { query: "Katze impfen lassen Termin", relevant: [], ho: true }
];
