// ── Composer command catalog ────────────────────────────────────────────────
// The slash commands the composer offers.
import type {
  ComposerCommandIcon,
  ComposerCommandPage,
  ComposerCommandSurface
} from "../contracts/composer-command-hint.js";

export interface ParsedComposerAction {
  type: "message" | "clear" | "compact";
  payload?: string;
}

/** Harness control slash ids — not model-intent prompts. */
export type ComposerControlAction = "clear" | "compact";

export function isComposerControlAction(value: string | undefined): value is ComposerControlAction {
  return value === "clear" || value === "compact";
}

export interface ComposerCommandDefinition {
  id: string;
  /** English; the other languages are keyed by id in `display-catalog/catalog-copy-*.ts`. */
  label: string;
  iconKey: ComposerCommandIcon;
  category: string;
  detail?: string;
  preferredTool?: string;
  artifactType?: string;
  instruction: string;
  /**
   * Surfaces where this slash command is offered in the palette and accepted
   * when typed. Omitted = both chat and code (same default as skills without
   * an explicit mode).
   */
  surfaces?: readonly ComposerCommandSurface[];
  /** Harness control — listed in the palette, executed outside the model turn. */
  control?: boolean;
  /** Opens this page of the client; always a control. */
  opens?: ComposerCommandPage;
}

const OPENS_A_PAGE = "Opens a page of the app. Not a model instruction.";

export const COMPOSER_COMMANDS: readonly ComposerCommandDefinition[] = [
  {
    id: "compact",
    iconKey: "compact",
    label: "Compact",
    category: "Session",
    detail: "Summarize older context into a bridge now",
    control: true,
    instruction: "Harness control: compact the live session history. Not a model instruction."
  },
  {
    id: "goal",
    iconKey: "goal",
    label: "Goal",
    category: "Session",
    detail: "Do not stop to ask until the task is finished",
    instruction:
      "Harness pin (/goal): continue until the task is done. The runtime already set untilDonePinned — do not yield with open work."
  },
  {
    id: "hooks",
    iconKey: "command",
    label: "Hooks",
    category: "Session",
    detail: "See, allow and switch what runs on its own here",
    surfaces: ["code"],
    control: true,
    opens: "hooks",
    instruction: OPENS_A_PAGE
  },
  {
    id: "mcp",
    iconKey: "connection",
    label: "Connectors",
    category: "Session",
    detail: "See, add and switch MCP connectors",
    control: true,
    opens: "mcp",
    instruction: OPENS_A_PAGE
  },
  {
    id: "skills",
    iconKey: "skill",
    label: "Skills",
    category: "Session",
    detail: "See, add and switch skills and plugins",
    control: true,
    opens: "skills",
    instruction: OPENS_A_PAGE
  },
  {
    id: "permissions",
    iconKey: "security",
    label: "Permissions",
    category: "Session",
    detail: "What runs without asking, rules and sandbox",
    surfaces: ["code"],
    control: true,
    opens: "security",
    instruction: OPENS_A_PAGE
  },
  {
    id: "dashboard",
    iconKey: "chart",
    label: "Dashboard",
    category: "Create",
    detail: "KPI, ranking, operational, or business analytics",
    preferredTool: "get_artifact_craft",
    artifactType: "dashboard",
    instruction:
      'Create an analytical dashboard page for KPI, ranking, operational, or business data. Call get_artifact_craft with family "dashboard" first and follow what it returns, then write the page with artifact action=create (a long page: workspace_create + workspace_append) and check it with workspace_browser_verify. Use real data from the request, choose a domain-specific signature element, and avoid planner/tracker layouts unless the user asks for them. When the request is a researched product/option comparison, compile findings into a dense page (feature matrix table, pricing/criteria, tradeoffs, fit scenarios, dated sources).'
  },
  {
    id: "planner",
    iconKey: "calendar",
    label: "Planner",
    category: "Create",
    detail: "Trips, schedules, routes, programs, and decision plans",
    preferredTool: "get_artifact_craft",
    artifactType: "planner",
    instruction:
      'Create a planning page for travel, schedules, routes, day plans, meal plans, or step-by-step programs. Call get_artifact_craft with family "planner" first and follow what it returns, then write the page with artifact action=create (a long page: workspace_create + workspace_append) and check it with workspace_browser_verify. Prioritize itinerary structure, map/list ergonomics, decision support, and editable local state over analytics cards.'
  },
  {
    id: "tracker",
    iconKey: "checklist",
    label: "Tracker",
    category: "Create",
    detail: "Fitness, habits, health, progress, notes, and routines",
    preferredTool: "get_artifact_craft",
    artifactType: "tracker",
    instruction:
      'Create a repeated-use tracker or personal workbench page for habits, fitness, health, routines, collections, notes, progress, or goals. Call get_artifact_craft with family "tracker" first and follow what it returns, then write the page with artifact action=create (a long page: workspace_create + workspace_append) and check it with workspace_browser_verify. Make controls actually persist and avoid fake analytics-only controls.'
  },
  {
    id: "whiteboard",
    iconKey: "frames",
    label: "Whiteboard",
    category: "Create",
    detail: "Frames you drag, resize, and annotate",
    preferredTool: "create_whiteboard_artifact",
    artifactType: "whiteboard",
    instruction:
      'Create a whiteboard: frames of notes, shapes, and diagrams the user can drag, resize, recolor, and annotate without a prompt. Send structure, not pixels: without x/y/w/h items stack neatly and frames grow; a mind map is ONE {mindmap: "Topic", children: [...]} item the renderer lays out; a flowchart is shapes plus connect ops. The renderer owns all markup. Landing pages, one-pagers, and free-form sites stay on create_artifact.'
  },
  {
    id: "widget",
    iconKey: "grid",
    label: "Inline Widget",
    category: "Create",
    detail: "Compact native table, cards, checklist, metrics, or timeline",
    preferredTool: "create_inline_widget",
    artifactType: "inline-widget",
    instruction:
      "Render a compact native inline widget in the chat. Use this for small tables, comparison cards, checklists, metric strips, or timelines with at most about 12 rows/items. Do not create an HTML artifact for this command unless the user explicitly asks for a full app."
  },
  {
    id: "table",
    iconKey: "table",
    label: "Table",
    category: "Analyze",
    detail: "Quick structured comparison or extracted table in chat",
    preferredTool: "create_inline_widget",
    artifactType: "inline-table",
    instruction:
      "Extract or compare the requested information as a compact table. Prefer create_inline_widget with kind table when the result fits in chat; use an artifact only for long, interactive, or persistent datasets."
  },
  {
    id: "artifact",
    iconKey: "code",
    label: "HTML Artifact",
    category: "Create",
    detail: "General standalone app, page, prototype, or document",
    preferredTool: "artifact",
    artifactType: "html",
    instruction:
      "Create a standalone HTML artifact when the requested output is an app, page, interactive visual, prototype, or reusable document. For a dashboard, tracker or planner call get_artifact_craft with that family first."
  },
  {
    id: "research",
    iconKey: "search",
    label: "Research",
    category: "Analyze",
    detail: "Current-source research and synthesis",
    instruction:
      "Research with current web sources: ONE web_search (queries[]), ONE web_fetch (urls[] + goal + notes_path .mokun/research/notes.md). Findings persist to that file — workspace_read it before synthesizing slides/reports. Cite sources; do not paste full pages into chat. When the user asks for a report, deliver it after the research as a designed page: where get_artifact_craft is offered, call get_artifact_craft with medium research and follow the guide it returns."
  },
  {
    id: "report",
    iconKey: "report",
    label: "Report",
    category: "Create",
    detail: "A designed report page from sources or your own content",
    surfaces: ["chat"],
    preferredTool: "get_artifact_craft",
    artifactType: "report",
    instruction:
      "Create a designed report page. Decide the medium from the brief and say the choice in one line: when the content must be researched or sourced, research first (web_search, web_fetch; findings persist to .mokun/research/notes.md, cite sources), then call get_artifact_craft with medium research; when the user supplies the content, call get_artifact_craft with medium document. Follow the guide it returns. Use a Word file only when the user explicitly asks for Word."
  },
  {
    id: "compare",
    iconKey: "compare",
    label: "Compare",
    category: "Analyze",
    detail: "Criteria, tradeoffs, and recommendation",
    preferredTool: "create_inline_widget",
    artifactType: "comparison",
    instruction:
      "Compare options clearly. Use criteria, tradeoffs, recommendations, and a compact table or cards when helpful. If the user also asked for an HTML dashboard or deep research deliverable, write a dense dashboard page (matrix + sources, after get_artifact_craft with family dashboard) over a thin inline widget."
  },
  {
    id: "summarize",
    iconKey: "summary",
    label: "Summarize",
    category: "Analyze",
    detail: "Condense context into decisions and next steps",
    instruction:
      "Summarize the provided context into the most useful structure for the user. Preserve concrete details, decisions, dates, file paths, and next actions."
  },
  {
    id: "review",
    iconKey: "review",
    label: "Review",
    category: "Code",
    detail: "Ranked findings and a verdict on the change",
    surfaces: ["code"],
    instruction:
      "Review a change for bugs, regressions, risks and missing tests, and edit nothing. " +
      "Scope: what the user named (paths, a commit, a branch, a pull request); otherwise the uncommitted changes; with none of those, this branch against the one it started from. Read the whole diff and as much of the code around it as judging it takes. " +
      "Review a small diff yourself. When it covers several independent areas, give each area to its own read-only sub-agent (spawn_subagent, agent_type explore) at the same time, with its files, the intent of the change and this finding format. " +
      "Before you report a finding, your own or a sub-agent's, check it in the code: name the input or state that goes wrong and what happens then, and drop it when you cannot. Leave out style, and problems that were there before the change unless it makes them worse. " +
      "Report each finding once, the worst first: priority (P0 data loss, a security hole or a break for everyone; P1 wrong in normal use; P2 wrong in a rarer case; P3 minor), confidence in percent, file:line, what goes wrong, and the fix. " +
      "Close with a verdict, ready to merge or not, the findings that decide it, and what you did not check. Finding nothing is a valid result."
  },
  {
    id: "debug",
    iconKey: "debug",
    label: "Debug",
    category: "Code",
    detail: "Reproduce, inspect evidence, fix root cause",
    surfaces: ["code"],
    instruction:
      "Debug the reported failure with evidence first. Reproduce or inspect logs/runtime output before editing, identify the root cause, then make the smallest reliable fix and verify it."
  },
  {
    id: "fix",
    iconKey: "tools",
    label: "Fix",
    category: "Code",
    detail: "Narrow bug fix with verification",
    surfaces: ["code"],
    instruction:
      "Fix the described bug or broken behavior. Prefer a narrow change, preserve unrelated user edits, and run the most relevant verification before summarizing."
  },
  {
    id: "test",
    iconKey: "test",
    label: "Test",
    category: "Code",
    detail: "Run or add focused tests",
    surfaces: ["code"],
    instruction:
      "Add or run focused tests for the requested behavior. If tests fail, explain the failure and fix product code only when the requested task includes repair."
  },
  {
    id: "verify",
    iconKey: "verify",
    label: "Verify",
    category: "Code",
    detail: "Check implementation end to end",
    surfaces: ["code"],
    instruction:
      "Verify the current implementation end to end. Use typechecks, tests, builds, browser checks, or runtime inspection as appropriate, and report concrete evidence."
  },
  {
    id: "refactor",
    iconKey: "refactor",
    label: "Refactor",
    category: "Code",
    detail: "Improve structure without changing behavior",
    surfaces: ["code"],
    instruction:
      "Refactor without changing behavior. Keep the diff scoped, preserve public contracts, and run verification that would catch behavioral regressions."
  },
  {
    id: "explain",
    iconKey: "explain",
    label: "Explain",
    category: "Analyze",
    detail: "Explain code, artifacts, or concepts with references",
    instruction:
      "Explain the selected code, file, artifact, or concept clearly. Ground the answer in concrete references and avoid making changes unless explicitly asked."
  },
  {
    id: "security",
    iconKey: "security",
    label: "Security",
    category: "Code",
    detail: "Inspect injection, permissions, secrets, auth, and data leakage",
    surfaces: ["code"],
    instruction:
      "Inspect for security risks: injection, unsafe permissions, secret handling, dependency risk, auth/session mistakes, data leakage, and dangerous tool or shell behavior. Prioritize actionable findings."
  },
  {
    id: "commit",
    iconKey: "commit",
    label: "Commit",
    category: "Code",
    detail: "Split the changes into clean commits and make them",
    surfaces: ["code"],
    instruction:
      "Commit the current work. Read the git status, the whole diff and the git log first; the messages follow the style of the log. " +
      "Leave out what does not belong in the history (secrets, debug output, generated or unrelated files) and say what you left out and why. " +
      "Group the rest into commits that each hold one self-contained change together with its tests and docs, and order them so that the project works after every one: what other changes build on comes first. Work that is one change stays one commit. A file goes into one commit; when it holds two changes, keep them together and say so. " +
      "Make them in one git call (action=commit, commits=[{message, paths}]). When the user asks only for a message or a proposal, answer with that and commit nothing. Do not push. " +
      "Close with the commits you made and what is still uncommitted."
  },
  {
    id: "init",
    iconKey: "setup",
    label: "Set up project",
    category: "Code",
    detail: "Write or update AGENTS.md for this project",
    surfaces: ["code"],
    instruction:
      "Write the project's instructions for coding agents to AGENTS.md at the project root. If that file or another agent instruction file exists, keep what is still true and improve it rather than starting over. Read the manifests, build and test configuration, CI and the main source folders first, and state only what they show: the commands to build, test, lint and run a single test, the parts of the project and how they work together, and conventions that differ from what is usual. Leave out generic advice and anything a listing of the folder already tells. Keep it short."
  },
  {
    id: "plan",
    iconKey: "plan",
    label: "Plan",
    category: "Analyze",
    detail: "Concise assumptions, steps, risks, and validation",
    instruction:
      "Create a concise execution plan or decision plan. Separate assumptions, steps, risks, and validation. Do not implement unless the user asks to proceed."
  },
  {
    id: "prototype",
    iconKey: "prototype",
    label: "Prototype",
    category: "Create",
    detail: "Usable interaction prototype or design demo",
    preferredTool: "artifact",
    artifactType: "prototype",
    instruction:
      "Create a usable prototype or design demo. Pick the artifact type that fits the task, include real interactions instead of dead controls, and verify layout/functionality when possible."
  },
  {
    id: "handoff",
    iconKey: "continue",
    label: "Continue later",
    category: "Analyze",
    detail: "Continuation summary with files, state, and next steps",
    instruction:
      "Produce a compact continuation summary with current state, decisions, changed files, open questions, verification done, and exact next steps."
  }
] as const;
