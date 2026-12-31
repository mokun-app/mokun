/**
 * Dev-only page for looking at the agent editor without a runtime: vite dev
 * serves `/dev-harness/agent-editor.html`; the production build only takes
 * `index.html`, so this never ships. Query: `theme=light|dark`,
 * `agent=new|saved|changed` (default new; changed = saved with one rule added and one dropped), `code=1` hides the triggers like the Code
 * tab, `lang=de|es|fr|ja|zh-Hans` draws the UI in that language (a reload with
 * the dev-only `uiLocale`), `sheet=schedule|folder` opens the trigger sheet. Invented data; every runtime call is a stub.
 */

import { createRoot } from "react-dom/client";
import type { AgentEditorServices } from "../src/app/use-agent-editor-services.js";
import { blankAgentDraft, draftFromAgent } from "../src/domain/agent-editor.js";
import type {
  GrantConnectionView,
  GrantDiff,
  GrantRowFacts,
  GrantSectionsView,
  GrantsDescriptionView
} from "../src/domain/agent-grant-sections.js";
import type { AgentView } from "../src/domain/agents.js";
import { AgentEditor } from "../src/features/agents/AgentEditor.js";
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
const sheetParam = params.get("sheet");
const initialSheet = ["schedule", "folder", "pull_request"].find((kind) => kind === sheetParam) as
  "schedule" | "folder" | "pull_request" | undefined;
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const variant = params.get("agent");
const saved = variant === "saved" || variant === "changed";
const codeInFront = params.get("code") === "1";

document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;overflow:auto;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const REPORTS = "Read(//Users/alice/Documents/Reports/**)";
const REPORTS_WRITE = "Write(//Users/alice/Documents/Reports/**)";
const ARCHIVE = "Read(//Users/alice/Archive/**)";
const DOWNLOADS = "Read(//Users/alice/Downloads/**)";

/** The rules of the fully granted agent: every kind of row once. */
const FULL_GRANTS = [
  "mcp__notes__search",
  "mcp__notes__create",
  "mcp__issues",
  REPORTS,
  REPORTS_WRITE,
  ARCHIVE,
  "WebSearch",
  "WebFetch(domain:*)",
  "WebFetch(domain:example.org)",
  "Browser(domain:docs.example.net)",
  "Bash(git log:*)"
];

/** What the runtime sends with every row. */
function row(rowId: string, rules: string[]): GrantRowFacts {
  return { rowId, rules, unused: false, restore: { kind: "addRules", rules } };
}

function site(mode: "fetch" | "browser", rule: string, host?: string) {
  return {
    ...row(`${mode}:${host ?? "*"}`, [rule]),
    mode,
    ...(host ? { host } : {})
  };
}

/** The sections a grant list reads as (the runtime does this for real). */
function describe(grants: readonly string[]): GrantsDescriptionView {
  const has = (rule: string): boolean => grants.includes(rule);
  const notes = ["mcp__notes__search", "mcp__notes__create"].filter(has);
  const connections: GrantConnectionView[] = [
    {
      ...row("connection:notes", notes),
      server: "notes",
      label: "Team notes",
      connected: true,
      allTools: false,
      tools: [
        {
          name: "mcp_notes_search",
          label: "Search notes",
          allowed: has("mcp__notes__search"),
          hint: "reads"
        },
        { name: "mcp_notes_create", label: "Create a note", allowed: has("mcp__notes__create") }
      ]
    },
    {
      ...row("connection:issues", has("mcp__issues") ? ["mcp__issues"] : []),
      server: "issues",
      label: "Issue tracker",
      connected: true,
      allTools: has("mcp__issues"),
      tools: [
        {
          name: "mcp_issues_list",
          label: "List issues",
          allowed: has("mcp__issues"),
          hint: "reads"
        },
        { name: "mcp_issues_update", label: "Update an issue", allowed: has("mcp__issues") },
        {
          name: "mcp_issues_remove",
          label: "Delete an issue",
          allowed: has("mcp__issues"),
          hint: "destructive"
        }
      ]
    },
    {
      ...row("connection:mail", []),
      server: "mail",
      label: "Mail",
      connected: false,
      allTools: false,
      tools: []
    }
  ];
  const folders = [
    {
      path: "/Users/alice/Documents/Reports",
      label: "Reports",
      rules: [REPORTS, REPORTS_WRITE],
      level: "readWrite" as const
    },
    { path: "/Users/alice/Archive", label: "Archive", rules: [ARCHIVE], level: "read" as const },
    {
      path: "/Users/alice/Downloads",
      label: "Downloads",
      rules: [DOWNLOADS],
      level: "read" as const
    }
  ]
    .filter((folder) => folder.rules.some(has))
    .map((folder) => ({
      ...row(`folder:${folder.path}`, folder.rules.filter(has)),
      ...folder,
      label: folder.path
    }));
  return {
    summary: "",
    items: [],
    sections: {
      connections,
      folders,
      web: {
        ...(has("WebSearch") ? { search: row("search", ["WebSearch"]) } : {}),
        sites: [
          ...(has("WebFetch(domain:*)") ? [site("fetch", "WebFetch(domain:*)")] : []),
          ...(has("WebFetch(domain:example.org)")
            ? [site("fetch", "WebFetch(domain:example.org)", "example.org")]
            : []),
          ...(has("Browser(domain:docs.example.net)")
            ? [site("browser", "Browser(domain:docs.example.net)", "docs.example.net")]
            : [])
        ]
      },
      commands: has("Bash(git log:*)")
        ? [
            {
              ...row("command:git log:*", ["Bash(git log:*)"]),
              command: "git log:*",
              pattern: true
            }
          ]
        : [],
      other: []
    }
  };
}

/** Rows one list has and the other lacks (the runtime does this for real). */
function compare(current: GrantSectionsView, before: GrantSectionsView): GrantDiff {
  const ids = (sections: GrantSectionsView): string[] =>
    [
      ...sections.connections.filter((entry) => entry.rules.length > 0),
      ...sections.folders,
      ...(sections.web.search ? [sections.web.search] : []),
      ...sections.web.sites,
      ...sections.commands
    ].map((entry) => entry.rowId);
  const now = new Set(ids(current));
  const had = new Set(ids(before));
  const gone = <Row extends GrantRowFacts>(rows: Row[]): Row[] =>
    rows.filter((entry) => had.has(entry.rowId) && !now.has(entry.rowId));
  return {
    added: new Set([...now].filter((id) => !had.has(id))),
    changed: new Set(),
    removed: {
      connections: gone(before.connections),
      folders: gone(before.folders),
      web: {
        ...(before.web.search && !now.has("search") ? { search: before.web.search } : {}),
        sites: gone(before.web.sites)
      },
      commands: gone(before.commands),
      other: []
    }
  };
}

const services: AgentEditorServices = {
  describeGrants: async (current, before) => {
    const described = describe(current);
    return before
      ? { ...described, diff: compare(described.sections, describe(before).sections) }
      : described;
  },
  editGrants: async (current) => [...current],
  previewTrigger: async () => ({
    valid: true,
    summary: "Mondays at 8:00 AM",
    next: ["2026-11-09T08:00:00", "2026-11-16T08:00:00", "2026-11-23T08:00:00"]
  }),
  listFlows: async () => ["Sign in"],
  listSkills: async () => [
    { id: "pdf", name: "PDF" },
    { id: "docx", name: "Word documents" }
  ],
  draftFromText: async () => null,
  suggestName: async () => null
};

const weekly: AgentView = {
  name: "weekly-report",
  title: "Weekly report",
  description: "A short weekly report on what changed in the team notes.",
  prompt:
    "Collect what changed in the team notes this week, check example.org for the release notes and write a short report into Reports.",
  source: "user",
  readOnly: false,
  tools: [],
  triggers: [{ kind: "schedule", every: "week", at: "08:00", days: ["mon"] }],
  triggerSummaries: ["Mondays at 8:00 AM"],
  grants: saved ? FULL_GRANTS : [],
  skills: saved ? ["pdf", "docx"] : [],
  grantLabels: [],
  notifyMode: "when_result",
  paused: false,
  waiting: false,
  status: "idle",
  statusLabel: "Not run yet"
};

const original = saved ? weekly : null;
const baseDraft = original ? draftFromAgent(original, "user") : blankAgentDraft("user");
// "changed": the draft added one folder and dropped web search against the saved agent.
const draft =
  variant === "changed"
    ? { ...baseDraft, grants: [...FULL_GRANTS.filter((rule) => rule !== "WebSearch"), DOWNLOADS] }
    : baseDraft;
const done = async (): Promise<null> => null;

const root = document.getElementById("root")!;
root.style.cssText = "height:auto;overflow:visible";
document.documentElement.style.cssText = "height:auto;overflow:auto";
document.body.style.height = "auto";
createRoot(root).render(
  <div style={{ width: "100%", maxWidth: 1180, margin: "0 auto" }}>
    <AgentEditor
      mode={mode}
      initialSheet={initialSheet}
      draft={draft}
      original={original}
      codeInFront={codeInFront}
      modelOptions={[{ provider: "local", model: "demo-model" }]}
      appDefaultModel={{ provider: "local", id: "demo-model" }}
      servingFor={async () => null}
      thinkingFor={async () => null}
      services={services}
      onPickFolder={async () => null}
      onReload={async () => original}
      onSaveAndRun={done}
      onRunSaved={done}
      pending={[]}
      onConnect={() => console.info("[harness] connect")}
      onBack={() => console.info("[harness] back")}
      onSave={done}
      onTestRun={done}
      waiting={[]}
      onAnswerWaiting={done}
      onDryRun={async () => ({ ok: true, value: "harness-session" })}
      onDelete={done}
      loadRuns={async () => ({ ok: true, value: [] })}
      onOpenRun={done}
      onSetPaused={done}
      onCheck={async () => ({ ok: true, value: { ok: true, problems: [] } })}
      onTrust={done}
      linkConsent={{ allowed: false, revoke: () => console.info("[harness] revoke") }}
      onOpenLibrary={() => console.info("[harness] library")}
    />
  </div>
);
