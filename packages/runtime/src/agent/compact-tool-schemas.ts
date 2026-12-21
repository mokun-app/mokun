import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import { DOCUMENT_BLOCK_SHAPES } from "../tools/definitions/artifact-spec-schemas.js";
import { shortenParameterDescription } from "./parameter-description-shortener.js";
import { applySpecShapes } from "./wire-spec-shapes.js";

/**
 * Tools whose wire schemas are compacted at freeze time.
 *
 * Always-on workspace/shell tools keep a short routing card (job / when-not /
 * how / foreign name) and drop nested parameter prose. Heavy create_* /
 * office schemas keep a one-line router description and strip nested parameter
 * prose — doctrine lives in `get_artifact_craft` / craft packs / renderers.
 */
const COMPACT_SCHEMA_TOOLS = new Set([
  "workspace_read",
  "workspace_reduce",
  "workspace_ls",
  "workspace_replace",
  "workspace_search",
  "workspace_glob",
  "workspace_create",
  "workspace_edit_anchored",
  "shell_exec",
  "shell_task",
  "shell_start",
  "final_answer",
  // Deliverable schemas — large nested specs; compact on every surface.
  "create_presentation",
  "create_artifact",
  "create_document",
  "create_spreadsheet",
  "create_whiteboard_artifact",
  "run_analysis",
  "workspace_browser_verify",
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_web_smoke",
  "workplan",
  "project_map",
  "workspace_bootstrap_stack",
  "request_user_input",
  "request_run_goal",
  "web_search",
  "web_fetch",
  "workspace_read_symbol",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "workspace_read_skeleton",
  "workspace_find_references",
  "workspace_search_structural",
  "scip_index_workspace",
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_quality_scan",
  "workspace_verify_project",
  "workspace_perf_scan",
  "workspace_package_security_check",
  "validate_artifact",
  "get_artifact_craft",
  "download_file"
]);

/**
 * Routing card on the wire (Job / When-not / How / foreign name). Always-on
 * workspace tools carry a description: without one, models called Read/Bash
 * or preferred workspace_edit_anchored because only that schema had prose.
 */
const COMPACT_ROUTING_DESCRIPTION: Record<string, string> = {
  workspace_read:
    "Read a file. How: {path} or {paths}; numbered lines. Documents: {ref} copied from a hit or heading (file#Sheet!A1:F40, file#p=4, file#slide=7, file#table=2); a long read ends with the next ref. Not cat/head in a shell. Prefer view=skeleton when exploring. Hashline profiles prefix hash-line anchors on reads — they are display chrome, stripped from all edit/search arguments, and do not make duplicate lines unique. Use a unique span or replace_all on workspace_replace. Otherwise include_anchors=true only before workspace_edit_anchored recovery.",
  workspace_replace:
    "PREFERRED targeted edit. Classic: unique old_string -> new_string, or edits[]; all batches are atomic, and a miss writes nothing and reports failed_index/matched_indices. Capable models may instead pass one atomic patch: *** Begin Patch, then *** Add File: path (+ content lines), *** Delete File: path, or *** Update File: path with @@ hunks (context lines unchanged, - removed, + added), optional *** Move to: path, then *** End Patch. Patch hunk failures report failed_hunk, not failed_index. Never mix patch with classic arguments. Not workspace_edit_anchored (recovery after replace fails). Hash-line prefixes in old_string are stripped before match. Never retry the identical needle. For a whole-file rewrite use workspace_create with the FULL file.",
  workspace_edit_anchored:
    "RECOVERY edit after workspace_replace failed. Requires workspace_read with include_anchors=true; copy hash-line anchors. Prefer workspace_replace for normal patches. For a whole-file rewrite use workspace_create.",
  workspace_create:
    "Create or overwrite a whole file. How: {path, content}. For existing files prefer workspace_replace after a read; content is always the FULL file. Not shell heredoc writes.",
  workspace_search:
    "Search file contents, including inside PDF/Word/Excel/PowerPoint (document hits end with a ref to open). How: {query} literal by default (numbers match any spelling); regex=true for patterns; include/exclude globs may be workspace-relative or relative to path. Prefer it over rg/grep/git grep in a shell.",
  workspace_glob:
    "Find files by glob. How: {pattern} e.g. src/**/*.ts, optional {path}; details/sort/kind for size, date and kind. Prefer it over find/fd in a shell.",
  workspace_ls:
    "List a directory, or find files by glob. How: optional {path}; {pattern} e.g. src/**/*.ts finds matching files recursively under path (globs workspace- or path-relative; 120 shown unless limit raises it, max 500); add details/sort (mtime|size)/kind/modified_after/offset for size, date and kind per entry. Prefer it over find/fd/ls in a shell.",
  workspace_reduce:
    "Budget-friendly file view (skeleton or excerpt). Prefer over a full workspace_read when exploring large files.",
  shell_exec:
    "Run a shell command. How: {command}. Optional working_directory (workspace-contained). With the OS sandbox on, writes stay in the workspace, temp folders and toolchain caches and the network reaches at most the package registries and localhost; after a sandbox denial retry with escalate=true and the user is asked. A non-zero exit is the command's own result. For reading or searching workspace files prefer workspace_read / workspace_search / workspace_ls pattern.",
  shell_task:
    "Operate a background task from shell_start/shell_exec. How: {action, task_id}: wait (timeout_ms), read (offset, max_chars), stdin (input, append_newline, close_stdin), kill; list takes no task_id (limit).",
  final_answer: "End the turn with a user-visible answer.",
  create_presentation:
    "Create a .pptx from a compact JSON slide spec (not pptxgenjs, LibreOffice, or pip). One layout per slide; keys of another layout are ignored. Mode append or patch with inventory[].index.",
  create_artifact:
    "Create a compact artifact under artifacts/. For HTML icons use Phosphor `ph ph-NAME` (invalid names auto-correct). For a dashboard / tracker / planner page call get_artifact_craft with that family first, then write the page. Before a designed page (deck, document, website, app mockup, …), call get_artifact_craft with its `medium` first and follow what it returns.",
  create_document:
    "Create a .docx (or format pdf: print PDF) from typed JSON blocks (not LibreOffice, python-docx, or pip); chart blocks are host-drawn. " +
    `${DOCUMENT_BLOCK_SHAPES} ` +
    'Mode append (end) or patch [{index, delete?, insert?, block?}]. Inventory in the result is the patch target list. Call get_artifact_craft("document") for the contract. Never hand-write OOXML.',
  create_spreadsheet:
    'Create a .xlsx from a compact JSON spec (not openpyxl/pip). Sheets + optional formulas/theme; a sheet {name, from:"data.csv"} reads its rows from a file (send no rows). Mode append (end) or patch [{index, delete?, insert?, sheet?}]; cells of an existing workbook: edit_document. Inventory is the patch target list. Never hand-write OOXML.',
  create_whiteboard_artifact:
    'Whiteboard the user edits live. Send structure, not pixels: x/y/w/h optional — elements stack, frames grow. Mind map = ONE element {mindmap:"Topic", children:["…", {text, children:[…]}]}, laid out for you (add a node: {op:add,parent:"<node>",text}). Elements: {sticky:"…",color?}|{text:"…"}|{bullets:[…]}|{shape:"rect|roundRect|ellipse|diamond|…",text?,color?}|{table:[["Head","Head"],["…","…"]]}|{card,assignee?,due?:"YYYY-MM-DD"}|{emoji}|{points:[{x,y}]}|{mindmap,children}; color = yellow|pink|green|blue|orange|purple|gray|red or #rrggbb; any item may carry rotation, locked, group. New: whiteboard {title, board?:{color}, frames:[{name, elements:[…]}]}. Change: ops as plain JSON — {op:add,frame,…element} | {op:update|move,id,…fields, frame?} | {op:remove,id} | {op:add_frame,name} | {op:update_frame,frame,rename?,notes?} | {op:update_board,title?,color?} | {op:connect,from,to,label?} | {op:comment,on,text} | {op:resolve_comment,id}. id = the readable id in the returned board outline, or the item\'s exact words. Same words re-sent = update, never a duplicate; nothing omitted is deleted.',
  // Keep the sandbox API on the wire: compact replaces the full analysis-tools
  // description, so the distinction between tool arguments and preloaded Python
  // values must survive compaction.
  run_analysis:
    "Python, no network/pip; omit code to inspect. inputs=[refs|dir/]: dfs[name] tables, texts[name] text; df/rows/columns, file_text (not a path; path is a tool argument only). Code may read files (pd.read_*, open, glob), read_document(ref) any doc, write csv/png to OUT_DIR. State persists per session; assign result; output_file saves.",
  workspace_browser_verify:
    "Headless browser verify/inspect for local HTML or a dev URL; one call loads, interacts, asserts, screenshots. Never pip/npm-install a browser driver. How: omit url for static HTML; pass url for a running server.",
  workspace_integration_check:
    "Vanilla HTML/IIFE wiring check (duplicate globals, boot functions, local refs). Not a browser. How: optional {paths}. After multi-script HTML work.",
  workspace_asset_integration_check:
    "Check researched/downloaded assets are referenced from code. Not a visual QA. How: optional {paths}. After image/zip acquisition.",
  workspace_web_smoke:
    "One-shot local HTML smoke (integration + fetch). How: optional {html_path}. Prefer this over python http.server loops.",
  workplan:
    "Unified planning frontdoor with one canonical store per scope. How: scope=workplan for this conversation's durable plan, actions status|add_step|start_step|complete_step|cancel_step|replan|insert_slice|set_active; scope=project_map with status|plan|forbid|sync|check. Use exact step_id from status.",
  project_map:
    "Optional path ledger in .mokun/project-map.json. Not a file create. How: {action} status|plan|forbid|sync|check plus paths[]. The harness does not choose the stack.",
  workspace_bootstrap_stack:
    "Opt-in scaffold catalog (npm/pip/cargo/...). Not a mandate and not vanilla-web by default. How: {action: list|bootstrap|status, stack}. Skip if you will write manifests yourself.",
  workspace_read_symbol:
    "Read one function/class body by name (tree-sitter). Not a text search and not a whole-file read. How: {path, symbol} e.g. AuthService.login.",
  workspace_replace_symbol:
    "Replace a whole function/class body by name. Prefer this over old_string/new_string edits for structural edits. How: replacements[{path, symbol, text}].",
  workspace_rename_symbol:
    "Rename a symbol across paths via the AST index. Prefer this over search-then-replace edits for identifier renames. How: {existing_symbol, new_symbol, paths}.",
  workspace_read_skeleton:
    "List top-level signatures without bodies. Cheaper than Read when exploring. How: {paths} (max 8).",
  workspace_find_references:
    "Find definitions and call sites (bindings, not text). Not a text search. How: {symbol, path?}.",
  workspace_search_structural:
    "Search code by AST shape with $NAME/$$$. Not a text search, not a filesystem path or English phrase. How: {pattern} e.g. 'export function $NAME($$$ARGS)'.",
  scip_index_workspace:
    "Build the SCIP binding index (TypeScript/JavaScript only) so reference lookups are complete. Not a search. How: no args. Run once per repo or after a large branch switch.",
  workspace_consistency_check:
    "Lightweight QA on changed files (imports, spelling drift). Not tests. How: optional {paths}. After multi-file edits, before verify_project.",
  workspace_contract_check:
    "Shared-name contract check (.mokun/project-contracts.json). Not tests. How: optional {paths}. After greenfield multi-file edits.",
  workspace_quality_scan:
    "Maintainability scan (god files, dupes, secrets). Not eslint. How: optional {paths}. After 2+ code files, before done.",
  workspace_verify_project:
    "Canonical project verify frontdoor (typecheck/lint/tests/audit, selected static QA). Not a single test runner via shell. How: {paths?, profile?: default|full, checks?: consistency|contract|quality|perf|integration|asset_integration|web_smoke|package_security|environment}. Browser evidence stays in workspace_browser_verify. success:true only when executed checks pass.",
  workspace_perf_scan:
    "Static perf heuristics on changed source (hot-loop drawing, duplicate renders). Not a benchmark. How: optional {paths}.",
  workspace_package_security_check:
    "Node supply-chain scan (lockfile, lifecycle scripts, typosquats). Not npm audit. How: no args. After package.json edits, before npm install.",
  request_user_input:
    "Pause for a blocking user decision. How: questions[] of {question, kind, options}. Do not ask in prose.",
  request_run_goal:
    "Reclassify this submit as investigate (answer/findings) or change (edit). Expensive switches ask the user.",
  web_search:
    "Search the web. Prefer queries[]; source_kind/similar_to/allowed_domains filter; page for later results.",
  web_fetch:
    "Fetch URL(s) as markdown. Every call needs url or urls[] — no other argument names a page. mode fetch|collect|scrape selects normal fetch, persisted collection, or one-page structured scrape; goal says which facts you need (long pages are digested or cut to it); notes_path (.md under .mokun/research/) appends each page's excerpt there; crawl_depth for a small graph; headers for allowlisted auth.",
  validate_artifact:
    'Job: deterministic static QA on an artifact, without reading or rewriting the whole file. How: {path, at_seconds?}. HTML pages: shell, viewport, emoji used as icons, localStorage when the page takes input, responsive CSS, accessibility, reduced motion, duplicate IDs, malformed closing tags, horizontal-overflow risks, dead placeholder controls such as href="#". .docx/.xlsx/.pptx/.pdf (artifacts or working folder): re-opens the file against its spec — missing tables/pictures/charts/slides, formulas without cached values, empty slides/pages. Animation or 3D page: also the film (empty first frame, frozen stretches, text cut off or overlapping, a picture that differs after scrubbing back, layout properties animated, clock/random in the source); at_seconds attaches one labelled contact sheet. Use after creating an artifact or Office file, before a repair. Not a page run: it never clicks or executes the page.',
  get_artifact_craft:
    "Job: the craft guide for what you are about to build; call it before a non-trivial page, deck, document, dashboard or other designed output. How: {medium} = deck, document, website, app_mockup, research, resume, html_email, animation, object_3d, color_type, wireframe, dashboard or blank — chosen from what will exist when you are done and how it is used (slide by slide, an app screen, a page to scroll, a page to print or read, a chart-led overview, an email, a moving piece, boxes and arrows), not from single words in the brief; state the choice in one line, and ask one short question only if two media fit equally and the choice changes the result. A medium with a design skill returns that skill (instructions, files, templates, page marker); otherwise {family} returns the abstract craft doctrine: dashboard, planner, tracker, whiteboard, html_presentation, interactive_page, print_page, document (Word), edit_ops (op signatures for editing an existing Office file or PDF). Same call, same guide; omit medium or pass list to list families. Not an HTML template.",
  download_file:
    "Job: save a binary or other non-text asset from a URL into the workspace (images PNG/JPG/SVG/GIF/WebP, fonts, zip archives). How: {url, path?}. Not web_fetch, which is text-only. A suspiciously small file (an HTML error page): inspect the redirect chain with shell_exec `curl -sLI <url>` (inside the sandbox retry with escalate=true after a denial), or web_fetch the asset page for direct links; some sites chain 2-3 redirects or build download links with JavaScript.",
  shell_start:
    "Start a long-running shell command in the background; returns task_id. Optional working_directory (workspace-contained); escalate=true leaves OS sandbox after a prompt."
};

export {
  PARAMETER_DESCRIPTION_MAX_CHARS,
  shortenParameterDescription
} from "./parameter-description-shortener.js";

function shortenParameterDescriptions(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(shortenParameterDescriptions);

  const obj = value as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(obj)) {
    if (key === "description" && typeof child === "string") {
      const short = shortenParameterDescription(child);
      if (short) next[key] = short;
      continue;
    }
    next[key] = shortenParameterDescriptions(child);
  }
  return next;
}

function compactToolSpec(spec: ProviderToolDefinition): ProviderToolDefinition {
  const fn = spec.function;
  // Shorten first, then write the listed deep specs as shape lines — the
  // shape carries the shortened field descriptions (`wire-spec-shapes.ts`).
  const parameters =
    fn.parameters && typeof fn.parameters === "object"
      ? applySpecShapes(
          fn.name,
          shortenParameterDescriptions(fn.parameters) as Record<string, unknown>
        )
      : undefined;
  // Parameter prose is shortened, not stripped, for every frozen surface (one
  // schema set for every serving class). Keep each tool's top-level routing
  // card (or its original description) so selection remains legible.
  if (!COMPACT_SCHEMA_TOOLS.has(fn.name)) {
    return {
      ...spec,
      function: {
        ...fn,
        ...(parameters !== undefined ? { parameters } : {})
      }
    };
  }

  const compactFn: ProviderToolDefinition["function"] = {
    name: fn.name,
    ...(parameters !== undefined ? { parameters } : {}),
    ...(fn.strict !== undefined ? { strict: fn.strict } : {}),
    ...((COMPACT_ROUTING_DESCRIPTION[fn.name] ?? fn.description)
      ? { description: COMPACT_ROUTING_DESCRIPTION[fn.name] ?? fn.description }
      : {})
  };

  return { ...spec, type: "function", function: compactFn };
}

/** Shrink tool schemas for local-model context budgets without changing tool names. */
export function compactToolDefinitions(specs: ProviderToolDefinition[]): ProviderToolDefinition[] {
  return specs.map(compactToolSpec);
}
