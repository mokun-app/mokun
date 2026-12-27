/**
 * Rail titles of tools whose step depends on a selector argument (`browser`
 * action, `git` action, `web_fetch` mode …), and the title entry shape both
 * tables share. `tool-rail-titles.ts` resolves a step against them.
 */

import { normalizeBrowserPaneArgs } from "../../tools/browser-pane/browser-pane-call.js";
import { normalizeSelector, pickSelector } from "../../tools/tool-selectors.js";
import type { StepTitleKey } from "../../display-catalog/step-titles-en.js";

/**
 * A tool's title per outcome. `running` reads as ongoing and `done` as
 * finished. `failed` and `cancelled` are complete titles that need no
 * conjugated verb; a tool with neither gets the neutral step titles.
 */
export interface ToolRailTitle {
  running: StepTitleKey;
  done: StepTitleKey;
  failed: StepTitleKey;
  cancelled: StepTitleKey;
}

export const entry = (
  running: StepTitleKey,
  done: StepTitleKey,
  failed: StepTitleKey,
  cancelled: StepTitleKey
): ToolRailTitle => ({ running, done, failed, cancelled });

export interface SelectorTitles {
  /** The call's selector value, normalized; "" when it names none. */
  select: (args: Record<string, unknown>) => string;
  /** Title per selector value; any other value keeps the tool's `TOOL_RAIL_TITLES` entry. */
  titles: Readonly<Record<string, ToolRailTitle>>;
}

/** An Office tool in `append` / `patch` mode changes the file it earlier created. */
function officeEditTitles(
  running: StepTitleKey,
  done: StepTitleKey,
  failed: StepTitleKey,
  cancelled: StepTitleKey
): SelectorTitles {
  return {
    select: (args) => {
      const mode = normalizeSelector(args.mode);
      return mode === "append" || mode === "patch" ? "edit" : "";
    },
    titles: { edit: entry(running, done, failed, cancelled) }
  };
}

/**
 * Tools that do many things behind one name (`browser`, `git`, ...): the title
 * names what the call did, because a rail of identical titles ("Browser (2)")
 * tells a reader nothing.
 */
export const TOOL_SELECTOR_TITLES: Readonly<Record<string, SelectorTitles>> = {
  browser: {
    select: (args) => pickSelector(normalizeBrowserPaneArgs(args), ["action"]),
    titles: {
      navigate: entry("opening_page", "opened_page", "couldnt_open_page", "cancelled_open_page"),
      new_tab: entry("opening_page", "opened_page", "couldnt_open_page", "cancelled_open_page"),
      snapshot: entry("reading_page", "read_page", "couldnt_read_page", "cancelled_read_page"),
      read_text: entry("reading_page", "read_page", "couldnt_read_page", "cancelled_read_page"),
      find: entry("reading_page", "read_page", "couldnt_read_page", "cancelled_read_page"),
      console: entry(
        "inspecting_page",
        "inspected_page",
        "couldnt_inspect_page",
        "cancelled_inspect_page"
      ),
      network: entry(
        "inspecting_page",
        "inspected_page",
        "couldnt_inspect_page",
        "cancelled_inspect_page"
      ),
      evaluate: entry(
        "running_page_check",
        "ran_page_check",
        "couldnt_run_page_check",
        "cancelled_run_page_check"
      ),
      screenshot: entry(
        "taking_screenshot",
        "took_screenshot",
        "couldnt_take_screenshot",
        "cancelled_take_screenshot"
      ),
      click: entry("clicking", "clicked", "couldnt_click", "cancelled_click"),
      hover: entry("hovering", "hovered", "couldnt_hover", "cancelled_hover"),
      drag: entry("dragging", "dragged", "couldnt_drag", "cancelled_drag"),
      type: entry("typing", "typed", "couldnt_type", "cancelled_type"),
      press: entry("pressing_key", "pressed_key", "couldnt_press_key", "cancelled_press_key"),
      set_value: entry(
        "filling_field",
        "filled_field",
        "couldnt_fill_field",
        "cancelled_fill_field"
      ),
      scroll: entry(
        "scrolling_page",
        "scrolled_page",
        "couldnt_scroll_page",
        "cancelled_scroll_page"
      ),
      back: entry("going_back", "went_back", "couldnt_go_back", "cancelled_go_back"),
      forward: entry("going_forward", "went_forward", "couldnt_go_forward", "cancelled_go_forward"),
      reload: entry(
        "reloading_page",
        "reloaded_page",
        "couldnt_reload_page",
        "cancelled_reload_page"
      ),
      wait: entry(
        "waiting_for_page",
        "waited_for_page",
        "couldnt_wait_for_page",
        "cancelled_wait_for_page"
      ),
      viewport: entry(
        "resizing_page",
        "resized_page",
        "couldnt_resize_page",
        "cancelled_resize_page"
      ),
      tabs: entry(
        "looking_at_tabs",
        "looked_at_tabs",
        "couldnt_look_at_tabs",
        "cancelled_look_at_tabs"
      ),
      switch_tab: entry(
        "switching_tab",
        "switched_tab",
        "couldnt_switch_tab",
        "cancelled_switch_tab"
      ),
      close_tab: entry("closing_tab", "closed_tab", "couldnt_close_tab", "cancelled_close_tab"),
      close: entry(
        "closing_browser",
        "closed_browser",
        "couldnt_close_browser",
        "cancelled_close_browser"
      ),
      batch: entry(
        "running_browser_steps",
        "ran_browser_steps",
        "couldnt_run_browser_steps",
        "cancelled_run_browser_steps"
      ),
      record_start: entry(
        "recording_steps",
        "recorded_steps",
        "couldnt_record_steps",
        "cancelled_record_steps"
      ),
      record_stop: entry(
        "saving_recording",
        "saved_recording",
        "couldnt_save_recording",
        "cancelled_save_recording"
      ),
      run_workflow: entry(
        "replaying_steps",
        "replayed_steps",
        "couldnt_replay_steps",
        "cancelled_replay_steps"
      ),
      list_workflows: entry(
        "listing_saved_steps",
        "listed_saved_steps",
        "couldnt_list_saved_steps",
        "cancelled_list_saved_steps"
      ),
      dialog: entry(
        "answering_dialog",
        "answered_dialog",
        "couldnt_answer_dialog",
        "cancelled_answer_dialog"
      ),
      upload: entry(
        "uploading_files",
        "uploaded_files",
        "couldnt_upload_files",
        "cancelled_upload_files"
      ),
      downloads: entry(
        "listing_downloads",
        "listed_downloads",
        "couldnt_list_downloads",
        "cancelled_list_downloads"
      ),
      pdf: entry(
        "saving_page_pdf",
        "saved_page_pdf",
        "couldnt_save_page_pdf",
        "cancelled_save_page_pdf"
      )
    }
  },
  git: {
    select: (args) => pickSelector(args, ["action"]),
    titles: {
      status: entry(
        "checking_changes",
        "git_status",
        "couldnt_check_changes",
        "cancelled_check_changes"
      ),
      diff: entry(
        "looking_at_changes",
        "git_diff",
        "couldnt_look_at_changes",
        "cancelled_look_at_changes"
      ),
      log: entry(
        "looking_at_history",
        "git_log",
        "couldnt_look_at_history",
        "cancelled_look_at_history"
      ),
      add: entry("staging", "staged", "couldnt_stage", "cancelled_stage"),
      commit: entry("committing", "committed", "couldnt_commit", "cancelled_commit"),
      push: entry("pushing", "pushed", "couldnt_push", "cancelled_push"),
      pr_review: entry(
        "working_on_pull_request",
        "pull_request",
        "couldnt_work_on_pull_request",
        "cancelled_work_on_pull_request"
      ),
      branch: entry(
        "managing_branches",
        "git_branch",
        "couldnt_manage_branches",
        "cancelled_manage_branches"
      ),
      stash: entry("stashing", "stashed", "couldnt_stash", "cancelled_stash"),
      worktree: entry(
        "managing_worktree",
        "worktree",
        "couldnt_manage_worktree",
        "cancelled_manage_worktree"
      )
    }
  },
  create_inline_widget: {
    select: (args) => normalizeSelector(args.kind),
    titles: Object.fromEntries(
      (
        [
          ["checklist", "checklist"],
          ["table", "table"],
          ["image-gallery", "image_gallery"],
          ["cards", "cards"],
          ["metric-strip", "metrics"],
          ["timeline", "timeline"]
        ] as const
      ).map(([kind, title]) => [
        kind,
        entry("building_widget", title, "failed_widget", "cancelled_widget")
      ])
    )
  },
  web_search: {
    select: (args) => (args.type === "images" || args.kind === "images" ? "images" : ""),
    titles: {
      images: entry(
        "searching_images",
        "searched_images",
        "couldnt_search_images",
        "cancelled_search_images"
      )
    }
  },
  web_fetch: {
    select: (args) => pickSelector(args, ["mode", "action"]),
    titles: {
      collect: entry(
        "collecting_pages",
        "collected_pages",
        "couldnt_collect_pages",
        "cancelled_collect_pages"
      ),
      scrape: entry("scraping_page", "scraped_page", "couldnt_scrape_page", "cancelled_scrape_page")
    }
  },
  create_whiteboard_artifact: {
    select: (args) => (Array.isArray(args.ops) && args.ops.length > 0 ? "edit" : ""),
    titles: {
      edit: entry("editing_board", "edited_board", "failed_whiteboard", "cancelled_whiteboard")
    }
  },
  create_document: officeEditTitles(
    "editing_word_doc",
    "edited_word_doc",
    "failed_word_doc",
    "cancelled_word_doc"
  ),
  create_spreadsheet: officeEditTitles(
    "editing_workbook",
    "edited_workbook",
    "failed_excel_workbook",
    "cancelled_excel_workbook"
  ),
  create_presentation: officeEditTitles(
    "editing_presentation",
    "edited_presentation",
    "failed_presentation",
    "cancelled_presentation"
  ),
  workplan: {
    select: (args) => normalizeSelector(args.scope),
    titles: {
      project_map: entry(
        "mapping_project",
        "project_map",
        "failed_project_map",
        "cancelled_project_map"
      )
    }
  },
  workspace_read: {
    select: (args) => normalizeSelector(args.view),
    titles: {
      skeleton: entry("reading_outline", "read_skeleton", "failed_overview", "cancelled_overview"),
      excerpt: entry("reading_excerpt", "read_excerpt", "failed_read", "cancelled_read"),
      reduce: entry("reducing", "reduced_read", "failed_condense", "cancelled_condense")
    }
  }
};
