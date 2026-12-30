/**
 * Short Cursor-style rail titles — one table, not a second prose switch.
 *
 * Maps each tool to its step-title keys; the words live in the display
 * catalog (`display-catalog/step-titles-*.ts`, one table per UI language).
 * Prose activity lines stay in `formatToolLabel`. Icons stay in
 * `resolveToolPresentationIcon`. Add a rail title here (or a special case in
 * `TOOL_SELECTOR_TITLES` for tools whose title depends on a selector
 * argument) — never a third label table.
 */

import type { StepTitleKey } from "../../display-catalog/step-titles-en.js";
import { entry, TOOL_SELECTOR_TITLES, type ToolRailTitle } from "./tool-rail-selector-titles.js";
import { CODE_RAIL_TITLES } from "./tool-rail-code-titles.js";
import type {
  DisplayPhrase,
  PresentationPhase,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";

/** Static / phase-aware titles for tools without arg-dependent naming. */
export const TOOL_RAIL_TITLES: Record<string, ToolRailTitle> = {
  ...CODE_RAIL_TITLES,
  web_search: entry("searching_web", "searched_web", "failed_web_search", "cancelled_web_search"),
  deep_research: entry(
    "researching",
    "deep_research",
    "failed_deep_research",
    "cancelled_deep_research"
  ),
  web_fetch: entry("fetching_page", "fetched_page", "failed_web_fetch", "cancelled_web_fetch"),
  web_collect: entry(
    "collecting_pages",
    "collected_pages",
    "couldnt_collect_pages",
    "cancelled_collect_pages"
  ),
  web_scrape: entry(
    "scraping_page",
    "scraped_page",
    "couldnt_scrape_page",
    "cancelled_scrape_page"
  ),
  web_monitor: entry(
    "checking_page",
    "page_snapshot",
    "failed_web_monitor",
    "cancelled_web_monitor"
  ),
  download_file: entry("downloading", "downloaded", "failed_download", "cancelled_download"),
  enable_mcp_server: entry(
    "enabling_mcp",
    "enable_mcp",
    "failed_enable_mcp",
    "cancelled_enable_mcp"
  ),
  search_mcp_tools: entry(
    "searching_integrations",
    "integration_search",
    "failed_search_integrations",
    "cancelled_search_integrations"
  ),
  call_mcp_tool: entry(
    "using_integration",
    "integration",
    "failed_integration",
    "cancelled_integration"
  ),
  run_mcp_script: entry(
    "using_integration",
    "integration",
    "failed_integration",
    "cancelled_integration"
  ),
  create_document: entry(
    "creating_word_doc",
    "created_word_doc",
    "failed_word_doc",
    "cancelled_word_doc"
  ),
  create_spreadsheet: entry(
    "creating_workbook",
    "created_workbook",
    "failed_excel_workbook",
    "cancelled_excel_workbook"
  ),
  create_presentation: entry(
    "creating_presentation",
    "created_presentation",
    "failed_presentation",
    "cancelled_presentation"
  ),
  create_whiteboard_artifact: entry(
    "creating_board",
    "created_board",
    "failed_whiteboard",
    "cancelled_whiteboard"
  ),
  create_artifact: entry("creating_file", "created_file", "failed_artifact", "cancelled_artifact"),
  update_artifact: entry(
    "updating_artifact",
    "updated_artifact",
    "failed_update_artifact",
    "cancelled_update_artifact"
  ),
  patch_artifact: entry(
    "patching_artifact",
    "patched_artifact",
    "failed_update_artifact",
    "cancelled_update_artifact"
  ),
  validate_artifact: entry(
    "validating_artifact",
    "validated_artifact",
    "failed_validate_artifact",
    "cancelled_validate_artifact"
  ),
  list_artifacts: entry(
    "listing_artifacts",
    "listed_artifacts",
    "failed_list_artifacts",
    "cancelled_list_artifacts"
  ),
  get_artifact_craft: entry(
    "reading_craft_guide",
    "craft_guide",
    "failed_craft_guide",
    "cancelled_craft_guide"
  ),
  // A stored step of a retired tool; never offered.
  image_playground_generate: entry(
    "generating_image",
    "generated_image",
    "failed_generate_image",
    "cancelled_generate_image"
  ),
  search_project_knowledge: entry(
    "searching_knowledge",
    "searched_knowledge",
    "failed_search_knowledge",
    "cancelled_search_knowledge"
  ),
  search_docs: entry(
    "searching_docs",
    "searched_docs",
    "failed_search_docs",
    "cancelled_search_docs"
  ),
  list_project_chats: entry(
    "listing_chats",
    "listed_chats",
    "failed_list_chats",
    "cancelled_list_chats"
  ),
  read_project_chat: entry("reading_chat", "read_chat", "failed_read_chat", "cancelled_read_chat"),
  list_sessions: entry(
    "listing_sessions",
    "listed_sessions",
    "failed_list_chats",
    "cancelled_list_chats"
  ),
  read_session: entry("reading_chat", "read_chat", "failed_read_chat", "cancelled_read_chat"),
  send_session_message: entry(
    "messaging_session",
    "messaged_session",
    "failed_message_chat",
    "cancelled_message_chat"
  ),
  session: entry(
    "listing_sessions",
    "listed_sessions",
    "failed_list_chats",
    "cancelled_list_chats"
  ),
  read_terminal: entry(
    "reading_terminal",
    "read_terminal",
    "failed_read_terminal",
    "cancelled_read_terminal"
  ),
  mark_chapter: entry("marking_chapter", "chapter", "failed_chapter", "cancelled_chapter"),
  suggest_side_task: entry(
    "suggesting_task",
    "suggested_task",
    "failed_suggest_task",
    "cancelled_suggest_task"
  ),
  draft_email: entry(
    "drafting_email",
    "drafted_email",
    "failed_draft_email",
    "cancelled_draft_email"
  ),
  suggest_followups: entry(
    "suggesting_followups",
    "suggested_followups",
    "failed_suggest_followups",
    "cancelled_suggest_followups"
  ),
  show_places: entry(
    "showing_places",
    "shown_places",
    "failed_show_places",
    "cancelled_show_places"
  ),
  browser: entry("using_browser", "browser", "failed_browser", "cancelled_browser"),
  create_inline_widget: entry(
    "building_widget",
    "rendered_widget",
    "failed_widget",
    "cancelled_widget"
  ),
  list_project_documents: entry(
    "listing_docs",
    "listed_docs",
    "failed_list_docs",
    "cancelled_list_docs"
  ),
  save_project_document: entry("saving_doc", "saved_doc", "failed_save_doc", "cancelled_save_doc"),
  update_project_instructions: entry(
    "updating_instructions",
    "updated_instructions",
    "failed_update_instructions",
    "cancelled_update_instructions"
  ),
  recall_memories: entry(
    "recalling",
    "recalled_memory",
    "failed_recall_memory",
    "cancelled_recall_memory"
  ),
  extract_memory: entry(
    "saving_memory",
    "saved_memory",
    "failed_save_memory",
    "cancelled_save_memory"
  ),
  load_skill: entry("loading_skill", "loaded_skill", "failed_load_skill", "cancelled_load_skill"),
  read_skill_file: entry(
    "reading_skill",
    "read_skill",
    "failed_read_skill",
    "cancelled_read_skill"
  ),
  mokun_app_status: entry(
    "checking_app_status",
    "checked_app_status",
    "failed_app_status",
    "cancelled_app_status"
  ),
  synthesize_skill: entry(
    "synthesizing_skill",
    "synthesized_skill",
    "failed_synthesize_skill",
    "cancelled_synthesize_skill"
  ),
  spawn_subagent: entry("spawning", "sub_agent", "failed_sub_agent", "cancelled_sub_agent"),
  subagent_task: entry("using_sub_agent", "sub_agent", "failed_sub_agent", "cancelled_sub_agent"),
  update_todo_list: entry("updating_todos", "todos", "failed_todos", "cancelled_todos"),
  workplan: entry("updating_workplan", "workplan", "failed_workplan", "cancelled_workplan"),
  request_user_input: entry(
    "waiting_for_your_answer",
    "asked_you",
    "failed_ask_user",
    "cancelled_ask_user"
  ),
  request_run_goal: entry(
    "switching_run_goal",
    "switched_run_goal",
    "failed_run_goal",
    "cancelled_run_goal"
  )
};

export type RailOutcome = "running" | "done" | "failed" | "cancelled";

/** A tool result flagged as an error is a failed step whatever phase carried it. */
export function railOutcome(phase: PresentationPhase, isError?: boolean): RailOutcome {
  if (phase === "cancelled") return "cancelled";
  if (phase === "failed" || isError === true) return "failed";
  return phase === "running" || phase === "pending" ? "running" : "done";
}

function lookupRailTitle(
  toolName: string,
  args: Record<string, unknown> | undefined
): ToolRailTitle | undefined {
  const name = toolName.toLowerCase();
  const selectors = args ? TOOL_SELECTOR_TITLES[name] : undefined;
  const selected = selectors?.select(args!);
  if (selectors && selected && Object.hasOwn(selectors.titles, selected)) {
    return selectors.titles[selected];
  }
  return TOOL_RAIL_TITLES[name];
}

/** The title key for a running or finished step; a stopped one is `stoppedStepTitle`'s. */
export function resolveRailTitle(
  toolName: string,
  phase: PresentationPhase,
  args?: Record<string, unknown>,
  isError?: boolean
): StepTitleKey | undefined {
  const meta = lookupRailTitle(toolName, args);
  if (!meta) return undefined;
  const outcome = railOutcome(phase, isError);
  if (outcome === "failed") return meta.failed;
  if (outcome === "cancelled") return meta.cancelled;
  return outcome === "running" ? meta.running : meta.done;
}

/**
 * The title of a step that did not finish: the tool's own failed or cancelled
 * title, else a neutral step title. Never the done form, which claims success,
 * and never a wrapper over the running form, which is a conjugated verb in
 * some languages; the target stays in the summary line.
 */
export function stoppedStepTitle(
  toolName: string,
  outcome: "failed" | "cancelled",
  args: Record<string, unknown> | undefined
): DisplayPhrase {
  const meta = lookupRailTitle(toolName, args);
  if (outcome === "failed") return { key: meta?.failed ?? "step_failed" };
  return { key: meta?.cancelled ?? "step_cancelled" };
}

/** The title of a call that never ran because the user said no. */
export const DECLINED_TITLE = "step_declined" satisfies StepTitleKey;

export const isDeclinedStep = (step: Pick<TurnStepSnapshot, "phrases">): boolean =>
  step.phrases?.title?.key === DECLINED_TITLE;

/** `title.*` are the wrapper phrases of turns stored before stopped steps had their own titles. */
const STOPPED_TITLE_KEYS: ReadonlySet<string> = new Set([
  "title.not_worked",
  "title.stopped",
  "step_failed",
  "step_cancelled",
  DECLINED_TITLE,
  ...[
    ...Object.values(TOOL_RAIL_TITLES),
    ...Object.values(TOOL_SELECTOR_TITLES).flatMap((s) => Object.values(s.titles))
  ].flatMap((meta) => [meta.failed, meta.cancelled])
]);

/** Whether a title already says the step failed or was stopped. */
export function isStoppedTitle(title: DisplayPhrase): boolean {
  return STOPPED_TITLE_KEYS.has(title.key);
}

export { TOOL_SELECTOR_TITLES, type ToolRailTitle };
