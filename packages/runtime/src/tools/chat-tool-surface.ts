/**
 * The chat builtin tool surface — FIXED per client profile.
 *
 * Qwen-family chat templates render the tool block before the system prompt,
 * so any mid-session growth re-prefills the whole conversation. Chat therefore
 * cold-pins every chat builtin once and never grows or shrinks the builtin
 * block per query: no intent router, no sticky groups, no loader tool. The
 * groups in `chat-tool-groups.ts` survive only as a descriptive catalog (GUI
 * hint, skill declared-tool resolution, usage attribution) — they never decide
 * what is offered. MCP is the one lazy surface (`enable_mcp_server`, pins);
 * large MCP servers stay off the wire behind the fixed `search_mcp_tools` /
 * `call_mcp_tool` pair (Integrations group).
 *
 * `prepareControllerTools` intersects this list with the executable pool, so
 * workspace-conditional builtins (project-chat readers outside a dedicated chat
 * project) drop out there — a per-workspace fact, stable for the session.
 */
import { designOutputTypeFromSummary } from "../chat/chat-workspace-summary.js";
import type { DesignOutputType } from "../design/design-project.js";
import {
  CHAT_FILES_MEMORY,
  CHAT_FILES_WRITE,
  CHAT_INTEGRATIONS_GROUP,
  CHAT_TASK_GROUP,
  CHAT_TOOL_GROUP_LABELS,
  CHAT_TOOL_GROUP_MEMBERS,
  CHAT_TOOL_GROUP_ORDER,
  CHAT_WEB_LOOKUP_GROUP,
  type ChatToolGroupId
} from "./chat-tool-groups.js";

/** Design tab project of one declared output type (`design/design-project.ts`). */
export type DesignToolProfile = `design-project:${DesignOutputType}`;

/**
 * Tool profiles. A design profile narrows only the chat builtin catalog to what
 * its output type's work uses; MCP and sub-agents follow the default rules there.
 * Every client of a conversation (Mac, phone) sees the one surface its runtime
 * latched for it. A chat space whose memory switch is off keeps the memory tools:
 * a save there is the model's trigger for the one-time opt-in question
 * (`offerMemory`), and the surface never changes when the user answers.
 */
export type ChatClientProfile = "default" | DesignToolProfile;

/**
 * The chat builtins of every Design tab project: files, the skill reader,
 * questions, the HTML artifact tools, page verification, tasks, web
 * lookup and integrations (Figma and other connectors). The
 * Office renderers, the other spec renderers, shell, analysis, deep research,
 * project knowledge and session tools stay off — about 49 kB of schemas the
 * design skills never call — room the template guides and `DESIGN.md` need.
 */
export const DESIGN_PROJECT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "workspace_pwd",
  "workspace_read",
  "workspace_ls",
  "workspace_search",
  ...CHAT_FILES_WRITE,
  "read_skill_file",
  "load_skill",
  "mokun_app_status",
  "request_user_input",
  "request_run_goal",
  "mark_chapter",
  "get_artifact_craft",
  "create_artifact",
  "read_artifact",
  "list_artifacts",
  "update_artifact",
  "patch_artifact",
  "validate_artifact",
  "workspace_browser_verify",
  ...CHAT_TASK_GROUP,
  ...CHAT_WEB_LOOKUP_GROUP,
  ...CHAT_INTEGRATIONS_GROUP
]);

/**
 * Tools only one output type's pack skill works with: the spec renderer of a
 * wireframe, the browser a design system reads a live site with,
 * the multi-source research loop behind a research report page. Keyed by
 * output type id; the design-pack vocabulary ratchet checks each skill against
 * its own type's surface.
 */
const DESIGN_OUTPUT_TYPE_TOOLS: Readonly<Partial<Record<DesignOutputType, readonly string[]>>> = {
  wireframe: ["create_whiteboard_artifact"],
  design_system: ["browser"],
  research: ["deep_research"]
};

/**
 * An `auto` project picks its medium from the brief and then follows that
 * type's skill, so it carries every type's own tools. The profile is latched
 * per session like any other, so the block stays byte-stable.
 */
const AUTO_DESIGN_TOOLS: readonly string[] = Object.values(DESIGN_OUTPUT_TYPE_TOOLS).flat();

function designOutputTypeTools(outputType: string): readonly string[] {
  if (outputType === "auto") return AUTO_DESIGN_TOOLS;
  return DESIGN_OUTPUT_TYPE_TOOLS[outputType as DesignOutputType] ?? [];
}

const CHAT_CATALOG_TOOL_NAMES: ReadonlySet<string> = new Set(
  Object.values(CHAT_TOOL_GROUP_MEMBERS).flat()
);

function designOutputTypeOfProfile(profile: ChatClientProfile | undefined): string | null {
  return profile?.startsWith("design-project:") ? profile.slice("design-project:".length) : null;
}

/** True when the given tool may be exposed to the given client profile. */
export function isToolAllowedForClientProfile(
  profile: ChatClientProfile | undefined,
  toolName: string
): boolean {
  const outputType = designOutputTypeOfProfile(profile);
  if (outputType === null || !CHAT_CATALOG_TOOL_NAMES.has(toolName)) return true;
  return (
    DESIGN_PROJECT_TOOL_NAMES.has(toolName) || designOutputTypeTools(outputType).includes(toolName)
  );
}

/** Chat catalog tools a profile does not offer — text that teaches tools filters against this. */
export function chatCatalogToolsNotOffered(profile?: ChatClientProfile): ReadonlySet<string> {
  return new Set(
    [...CHAT_CATALOG_TOOL_NAMES].filter((name) => !isToolAllowedForClientProfile(profile, name))
  );
}

/**
 * The profile a conversation runs under: a design project's declared output type
 * from the chat summary, else default. Callers that keep a session latch it once
 * (KV: the builtin block never changes mid-session).
 */
export function resolveChatClientProfile(workspaceSummary: string): ChatClientProfile {
  const outputType = designOutputTypeFromSummary(workspaceSummary);
  return outputType ? `design-project:${outputType}` : "default";
}

/**
 * Every chat builtin for this client profile, de-duplicated in catalog order.
 * Order here is diagnostics only — the wire uses the canonical builtin order.
 */
export function resolveChatToolSurface(profile?: ChatClientProfile): string[] {
  const names = new Set<string>(CHAT_FILES_MEMORY);
  for (const group of CHAT_TOOL_GROUP_ORDER) {
    for (const name of CHAT_TOOL_GROUP_MEMBERS[group]) names.add(name);
  }
  return [...names].filter((name) => isToolAllowedForClientProfile(profile, name));
}

/**
 * True when the user may switch this chat builtin off (Settings › Active tools).
 * The Integrations group is the door a switched-off tool stays reachable
 * through, so it is never switchable.
 */
export function isChatToolDeferrable(toolName: string): boolean {
  return (
    CHAT_CATALOG_TOOL_NAMES.has(toolName) &&
    !(CHAT_INTEGRATIONS_GROUP as readonly string[]).includes(toolName)
  );
}

/**
 * The long tail a default chat keeps off the wire: Office renderers and editor,
 * and the large or rare specialists, reachable through `search_mcp_tools` /
 * `call_mcp_tool`. `mark_chapter` and `suggest_followups` stay on the wire on
 * purpose: they are proactive UI tools the model never searches for, so
 * deferring them would silently drop chapter dividers and follow-up chips.
 * `create_whiteboard_artifact` stays too: a whiteboard request also matches
 * design skills on the wire, and a model that sees a skill but not the tool
 * loads the skill and hand-writes pages instead of searching.
 * Design projects keep their own surface (`DESIGN_PROJECT_TOOL_NAMES`).
 */
export const CHAT_DEFAULT_DEFERRED_TOOLS: readonly string[] = [
  "create_document",
  "create_presentation",
  "create_spreadsheet",
  "edit_document",
  "workspace_browser_verify",
  "deep_research",
  "create_inline_widget",
  "download_file",
  "workspace_edit_anchored",
  "workspace_search_structural",
  "show_places",
  "draft_email",
  "synthesize_skill",
  "mokun_app_status",
  "web_monitor"
];

/** What the user changed against the default pool (Settings › Active tools). */
export interface ChatToolOverrides {
  /** Tools switched off: deferred whatever the default says. */
  switchedOff?: readonly string[] | undefined;
  /** Tools pinned on: on the wire whatever the default says. */
  pinnedOn?: readonly string[] | undefined;
}

/** True when a default chat defers this tool before the user changes anything. */
export function isChatToolDeferredByDefault(toolName: string): boolean {
  return CHAT_DEFAULT_DEFERRED_TOOLS.includes(toolName) && isChatToolDeferrable(toolName);
}

/**
 * Chat builtins kept off the wire: (default pool ∪ switched off) − pinned on.
 * A deferred tool stays executable for the whole session — `search_mcp_tools`
 * finds it, `call_mcp_tool` or a direct call runs it
 * (`capability-call-admission.ts`) — and running it never changes the tool
 * block. The default pool applies to the general chat surface only; a switch
 * the user made applies to tools the profile allows.
 */
export function resolveChatDeferredToolNames(
  overrides: ChatToolOverrides = {},
  profile: ChatClientProfile = "default"
): Set<string> {
  const pinned = new Set(overrides.pinnedOn ?? []);
  const deferred = [
    ...(profile === "default" ? CHAT_DEFAULT_DEFERRED_TOOLS : []),
    ...(overrides.switchedOff ?? [])
  ];
  return new Set(
    deferred.filter(
      (name) =>
        isChatToolDeferrable(name) &&
        isToolAllowedForClientProfile(profile, name) &&
        !pinned.has(name)
    )
  );
}

/** One-line capability summary per catalog group — GUI hint copy, never model-facing. */
export const CHAT_TOOL_GROUP_SUMMARIES: Record<ChatToolGroupId, string> = {
  files: "Read, search and edit workspace files, project knowledge and skills",
  web: "Search the web, read pages, deep research, downloads and monitors",
  artifacts: "HTML pages (dashboards, planners, trackers) and whiteboards",
  word: "Word documents (.docx)",
  spreadsheets: "Excel workbooks (.xlsx), including edits to uploaded files",
  presentations: "PowerPoint decks (.pptx)",
  office_edits: "Edit existing Word, Excel and PowerPoint files in place",
  analysis: "Sandboxed Python/pandas analysis of tables and attachments",
  tasks: "A visible task list for multi-step work",
  code: "Run shell commands and smoke-test pages in a browser",
  integrations: "Find and run tools of connected integrations (MCP), and connect new ones"
};

export interface ChatToolCatalogGroup {
  id: ChatToolGroupId;
  label: string;
  summary: string;
  /** Offered tool names of this group, in catalog order. */
  toolNames: string[];
}

/**
 * Tools that ride inside a group's membership but are not its capability:
 * always-on memory, the skill / user-question / run-goal / session meta tools
 * and the cards (e-mail draft, follow-up chips, place card).
 */
const CATALOG_NON_CAPABILITY_TOOLS: ReadonlySet<string> = new Set([
  ...CHAT_FILES_MEMORY,
  "load_skill",
  "read_skill_file",
  "mokun_app_status",
  "synthesize_skill",
  "request_user_input",
  "request_run_goal",
  "session",
  "draft_email",
  "suggest_followups",
  "show_places"
]);

/** Members that belong to exactly one group — the ones that prove a capability. */
function groupDefiningTools(id: ChatToolGroupId): string[] {
  return CHAT_TOOL_GROUP_MEMBERS[id].filter(
    (name) =>
      !CATALOG_NON_CAPABILITY_TOOLS.has(name) &&
      CHAT_TOOL_GROUP_ORDER.every(
        (other) => other === id || !CHAT_TOOL_GROUP_MEMBERS[other].includes(name)
      )
  );
}

/**
 * Read-only "what can this chat do" catalog for the GUI hint. A group is listed
 * only when one of its DEFINING tools is offered, so a companion or non-project
 * chat never advertises a capability through a shared or meta tool (Word via
 * `get_artifact_craft`, Files via `load_skill`).
 */
export function buildChatToolCatalog(offeredToolNames: readonly string[]): ChatToolCatalogGroup[] {
  const offered = new Set(offeredToolNames);
  const catalog: ChatToolCatalogGroup[] = [];
  for (const id of CHAT_TOOL_GROUP_ORDER) {
    if (!groupDefiningTools(id).some((name) => offered.has(name))) continue;
    const toolNames = CHAT_TOOL_GROUP_MEMBERS[id].filter((name) => offered.has(name));
    catalog.push({
      id,
      label: CHAT_TOOL_GROUP_LABELS[id],
      summary: CHAT_TOOL_GROUP_SUMMARIES[id],
      toolNames: [...new Set(toolNames)]
    });
  }
  return catalog;
}
