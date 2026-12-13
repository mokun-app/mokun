/**
 * The bundled agent templates: ready definitions Mac, Tauri and iPhone render
 * the same way. This file holds the language-free part (triggers, tools,
 * grants, notification mode, setup hints, connector hints); the words are the
 * display catalog's (`display-catalog/agent-templates-<locale>.ts`). A template
 * only uses what a definition file can say (`parseAgentFields` accepts every
 * field) and names no trigger kind the runtime does not serve.
 */

import { MCP_CONNECTOR_CATALOG } from "../../mcp/connector-catalog.js";
import { AGENT_TEMPLATE_TEXT_DE } from "../presentation/display-catalog/agent-templates-de.js";
import { AGENT_TEMPLATE_TEXT_EN } from "../presentation/display-catalog/agent-templates-en.js";
import { AGENT_TEMPLATE_TEXT_ES } from "../presentation/display-catalog/agent-templates-es.js";
import { AGENT_TEMPLATE_TEXT_FR } from "../presentation/display-catalog/agent-templates-fr.js";
import { AGENT_TEMPLATE_TEXT_JA } from "../presentation/display-catalog/agent-templates-ja.js";
import { AGENT_TEMPLATE_TEXT_ZH_HANS } from "../presentation/display-catalog/agent-templates-zh-hans.js";
import type {
  AgentTemplateId,
  AgentTemplateText
} from "../presentation/display-catalog/agent-template-text-types.js";
import { resolveDisplayLocale, type DisplayLocale } from "../presentation/display-locale.js";
import type {
  AgentDelivery,
  AgentSessionMode,
  AgentTrigger
} from "../sub-agent/agent-definition-fields.js";
import type { NotifyMode } from "./quiet-run.js";
import { withTriggerSummary, type AgentTriggerWire } from "./trigger-summary.js";

export type AgentTemplateCategory =
  | "work"
  | "documents"
  | "learning"
  | "home"
  | "watchers"
  | "on_call";

/** What the user still has to fill in before the agent is useful. */
export type AgentTemplateSetup = "folder" | "time" | "text";

/** A template as clients show it, in one language. */
export interface AgentTemplateWire {
  id: AgentTemplateId;
  category: AgentTemplateCategory;
  /** Suggested handle (the agent's file name and `@` name). */
  handle: string;
  title: string;
  description: string;
  instruction: string;
  triggers: AgentTriggerWire[];
  /** Tool names as a definition file spells them (Claude vocabulary). */
  tools: string[];
  grants: string[];
  notifyMode: NotifyMode;
  session: AgentSessionMode;
  deliver: AgentDelivery[];
  /** Catalog connectors (`MCP_CONNECTOR_CATALOG` ids) the template works better with. */
  connectors: string[];
  setup: AgentTemplateSetup[];
  /**
   * The folder the template's trigger path and its `Read(...)` grant are written for. A
   * client that lets the user pick another folder replaces exactly this text in both.
   */
  grantFolder?: string;
}

type TemplateBase = Omit<
  AgentTemplateWire,
  "id" | "title" | "description" | "instruction" | "triggers"
> & { triggers: AgentTrigger[] };

const folder = (path: string, pattern: string): AgentTrigger => ({ kind: "folder", path, pattern });
const schedule = (every: "day" | "weekday" | "hour", at: string, hours?: number): AgentTrigger => ({
  kind: "schedule",
  every,
  at,
  ...(hours ? { hours } : {})
});

function base(
  category: AgentTemplateCategory,
  handle: string,
  rest: Partial<TemplateBase>
): TemplateBase {
  return {
    category,
    handle,
    triggers: [],
    tools: [],
    grants: [],
    notifyMode: "always",
    session: "new",
    deliver: [],
    connectors: [],
    setup: [],
    ...rest
  };
}

const WEB = ["web_search", "web_fetch"];

/** The workspace the run starts in: every file grant stays inside it. */
const WORKSPACE_READ = "Read(./**)";
/** Where results go: the project library, never the folder a trigger watches. */
const LIBRARY_WRITE = "Edit(library/**)";

/** A trigger on one folder, with the read grant that matches it (scoped to that folder). */
function watchedFolder(
  path: string,
  pattern: string,
  rest: Partial<TemplateBase> = {}
): Partial<TemplateBase> {
  return {
    ...rest,
    triggers: [folder(path, pattern)],
    grants: [`Read(${path}/**)`, ...(rest.grants ?? [])],
    grantFolder: path,
    setup: ["folder"]
  };
}

const TEMPLATES: Readonly<Record<AgentTemplateId, TemplateBase>> = {
  "morning-briefing": base("work", "morning-briefing", {
    triggers: [schedule("weekday", "08:00")],
    tools: [...WEB, "Read"],
    grants: [...WEB, WORKSPACE_READ],
    connectors: ["todoist"]
  }),
  "weekly-review": base("work", "weekly-review", {
    triggers: [{ kind: "schedule", every: "week", at: "16:00", days: ["fri"] }],
    tools: ["Read", "Grep", "Glob"],
    grants: [WORKSPACE_READ],
    deliver: ["file"],
    connectors: ["linear", "notion"]
  }),
  "meeting-notes": base("work", "meeting-notes", {
    connectors: ["todoist", "linear"]
  }),
  "reply-draft": base("work", "reply", {}),
  "invoice-sorter": base("documents", "invoice-sorter", {
    ...watchedFolder("~/Downloads", "*.pdf", { grants: [LIBRARY_WRITE] }),
    tools: ["Read", "Write"],
    notifyMode: "when_result"
  }),
  "scan-to-archive": base("documents", "scan-archive", {
    ...watchedFolder("~/Documents/Scans", "*.pdf", { grants: [LIBRARY_WRITE] }),
    tools: ["Read", "Write"]
  }),
  "contract-deadlines": base("documents", "contract-deadlines", {
    ...watchedFolder("~/Documents/Contracts", "*.pdf", { grants: [LIBRARY_WRITE] }),
    tools: ["Read", "Write"],
    deliver: ["file"]
  }),
  textprofi: base("documents", "textprofi", {}),
  translator: base("documents", "translator", { tools: ["Read"], grants: [WORKSPACE_READ] }),
  flashcards: base("learning", "flashcards", {
    ...watchedFolder("~/Documents/Notes", "*.md", { grants: [LIBRARY_WRITE] }),
    tools: ["Read", "Write"],
    deliver: ["file"]
  }),
  "overnight-research": base("learning", "overnight-research", {
    triggers: [schedule("day", "02:00")],
    tools: WEB,
    grants: WEB,
    deliver: ["file"],
    setup: ["text"]
  }),
  "photo-renamer": base("home", "photo-renamer", {
    ...watchedFolder("~/Pictures/Export", "*.jpg", { grants: [LIBRARY_WRITE] }),
    tools: ["Read", "Write"],
    notifyMode: "when_result"
  }),
  "voice-memo-tasks": base("home", "voice-memo-tasks", {
    ...watchedFolder("~/Documents/Voice Memos", "*.m4a"),
    tools: ["Read"],
    deliver: ["file"],
    connectors: ["todoist", "linear"]
  }),
  "reminder-summary": base("home", "reminder", {
    tools: [...WEB, "Read"],
    grants: [...WEB, WORKSPACE_READ],
    setup: ["time", "text"]
  }),
  "page-watcher": base("watchers", "page-watcher", {
    triggers: [schedule("hour", "00:00", 6)],
    tools: ["web_fetch"],
    grants: ["web_fetch"],
    notifyMode: "when_result",
    session: "same",
    setup: ["text"]
  }),
  "subscription-check": base("watchers", "subscription-check", {
    triggers: [{ kind: "schedule", every: "cron", cron: "0 9 1 * *" }],
    tools: ["Read", "Grep", "Glob"],
    grants: [WORKSPACE_READ],
    notifyMode: "when_result",
    session: "same"
  }),
  "disk-backup-check": base("watchers", "disk-backup-check", {
    triggers: [schedule("day", "09:00")],
    tools: ["Bash", "Read"],
    grants: ["Bash(df:*)", "Bash(ls:*)", WORKSPACE_READ],
    notifyMode: "when_result",
    session: "same"
  }),
  "error-screenshot": base("on_call", "error-screenshot", {
    ...watchedFolder("~/Desktop", "Screenshot*"),
    tools: ["Read", "Grep", "Glob"],
    notifyMode: "when_result"
  }),
  "code-reviewer": base("on_call", "reviewer", {
    tools: ["Bash", "Read", "Grep", "Glob"],
    grants: ["Bash(git diff:*)", "Bash(git log:*)", "Bash(git status:*)", WORKSPACE_READ]
  })
};

const TEXT: Readonly<Record<DisplayLocale, AgentTemplateText>> = {
  en: AGENT_TEMPLATE_TEXT_EN,
  de: AGENT_TEMPLATE_TEXT_DE,
  es: AGENT_TEMPLATE_TEXT_ES,
  fr: AGENT_TEMPLATE_TEXT_FR,
  ja: AGENT_TEMPLATE_TEXT_JA,
  "zh-Hans": AGENT_TEMPLATE_TEXT_ZH_HANS
};

/** Every template in the client's UI language (unknown or absent = English). */
export function listAgentTemplates(locale?: unknown): AgentTemplateWire[] {
  const words = TEXT[resolveDisplayLocale(locale)];
  return (Object.keys(TEMPLATES) as AgentTemplateId[]).map((id) => ({
    id,
    ...TEMPLATES[id],
    triggers: TEMPLATES[id].triggers.map((trigger) => withTriggerSummary(trigger, locale)),
    ...words[id]
  }));
}

/** Connector ids a template may hint at. */
export function templateConnectorIds(): ReadonlySet<string> {
  return new Set(MCP_CONNECTOR_CATALOG.map((entry) => entry.id));
}
