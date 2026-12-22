import { escapeRegExp } from "../utils/literal-string.js";

export interface ParsedComposerAction {
  type: "message" | "clear" | "compact";
  payload?: string;
}

export type ComposerCommandSurface = "chat" | "code";

/** Harness control slash ids — not model-intent prompts. */
export type ComposerControlAction = "clear" | "compact";

export function isComposerControlAction(value: string | undefined): value is ComposerControlAction {
  return value === "clear" || value === "compact";
}

export interface ComposerCommandHint {
  id: string;
  label?: string;
  category?: string;
  detail?: string;
  preferredTool?: string;
  artifactType?: string;
  instruction?: string;
  source?: "builtin" | "skill" | "mcp-prompt" | "command-file";
  /** `mcp-prompt` entries: the server and prompt template the command renders. */
  mcpServer?: string;
  mcpPrompt?: string;
  skillId?: string;
  reason?: string;
  /** Autocomplete hint for expected arguments, e.g. `[issue-number]`. */
  argumentHint?: string;
  /** Surfaces where this command is offered. Omitted means both. */
  surfaces?: ComposerCommandSurface[];
  /**
   * When true, this is a harness control (`/compact`) — sendComposer must not
   * inject it as model intent; `parseComposerInput` / control handlers own it.
   */
  control?: boolean;
}

export interface ComposerCommandDefinition {
  id: string;
  label: string;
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
}

export const COMPOSER_COMMANDS: readonly ComposerCommandDefinition[] = [
  {
    id: "compact",
    label: "Compact",
    category: "Session",
    detail: "Summarize older context into a bridge now",
    control: true,
    instruction: "Harness control: compact the live session history. Not a model instruction."
  },
  {
    id: "goal",
    label: "Goal",
    category: "Session",
    detail: "Do not stop to ask until the task is finished",
    instruction:
      "Harness pin (/goal): continue until the task is done. The runtime already set untilDonePinned — do not yield with open work."
  },
  {
    id: "dashboard",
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
    label: "Research",
    category: "Analyze",
    detail: "Current-source research and synthesis",
    instruction:
      "Research with current web sources: ONE web_search (queries[]), ONE web_fetch (urls[] + goal + notes_path .mokun/research/notes.md). Findings persist to that file — workspace_read it before synthesizing slides/reports. Cite sources; do not paste full pages into chat. When the user asks for a report, deliver it after the research as a designed page: where get_artifact_craft is offered, call get_artifact_craft with medium research and follow the guide it returns."
  },
  {
    id: "report",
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
    label: "Summarize",
    category: "Analyze",
    detail: "Condense context into decisions and next steps",
    instruction:
      "Summarize the provided context into the most useful structure for the user. Preserve concrete details, decisions, dates, file paths, and next actions."
  },
  {
    id: "review",
    label: "Review",
    category: "Code",
    detail: "Bug, regression, risk, and test-gap review",
    surfaces: ["code"],
    instruction:
      "Review from a bug/risk/regression perspective. Lead with actionable findings and file/line references when code is involved."
  },
  {
    id: "debug",
    label: "Debug",
    category: "Code",
    detail: "Reproduce, inspect evidence, fix root cause",
    surfaces: ["code"],
    instruction:
      "Debug the reported failure with evidence first. Reproduce or inspect logs/runtime output before editing, identify the root cause, then make the smallest reliable fix and verify it."
  },
  {
    id: "fix",
    label: "Fix",
    category: "Code",
    detail: "Narrow bug fix with verification",
    surfaces: ["code"],
    instruction:
      "Fix the described bug or broken behavior. Prefer a narrow change, preserve unrelated user edits, and run the most relevant verification before summarizing."
  },
  {
    id: "test",
    label: "Test",
    category: "Code",
    detail: "Run or add focused tests",
    surfaces: ["code"],
    instruction:
      "Add or run focused tests for the requested behavior. If tests fail, explain the failure and fix product code only when the requested task includes repair."
  },
  {
    id: "verify",
    label: "Verify",
    category: "Code",
    detail: "Check implementation end to end",
    surfaces: ["code"],
    instruction:
      "Verify the current implementation end to end. Use typechecks, tests, builds, browser checks, or runtime inspection as appropriate, and report concrete evidence."
  },
  {
    id: "refactor",
    label: "Refactor",
    category: "Code",
    detail: "Improve structure without changing behavior",
    surfaces: ["code"],
    instruction:
      "Refactor without changing behavior. Keep the diff scoped, preserve public contracts, and run verification that would catch behavioral regressions."
  },
  {
    id: "explain",
    label: "Explain",
    category: "Analyze",
    detail: "Explain code, artifacts, or concepts with references",
    instruction:
      "Explain the selected code, file, artifact, or concept clearly. Ground the answer in concrete references and avoid making changes unless explicitly asked."
  },
  {
    id: "security",
    label: "Security",
    category: "Code",
    detail: "Inspect injection, permissions, secrets, auth, and data leakage",
    surfaces: ["code"],
    instruction:
      "Inspect for security risks: injection, unsafe permissions, secret handling, dependency risk, auth/session mistakes, data leakage, and dangerous tool or shell behavior. Prioritize actionable findings."
  },
  {
    id: "commit",
    label: "Commit Prep",
    category: "Code",
    detail: "Summarize diff and propose commit message",
    surfaces: ["code"],
    instruction:
      "Prepare the current work for commit: summarize the diff, flag risks or unrelated changes, propose a concise commit message, and do not stage or commit unless explicitly asked."
  },
  {
    id: "plan",
    label: "Plan",
    category: "Analyze",
    detail: "Concise assumptions, steps, risks, and validation",
    instruction:
      "Create a concise execution plan or decision plan. Separate assumptions, steps, risks, and validation. Do not implement unless the user asks to proceed."
  },
  {
    id: "prototype",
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
    label: "Continue later",
    category: "Analyze",
    detail: "Continuation summary with files, state, and next steps",
    instruction:
      "Produce a compact continuation summary with current state, decisions, changed files, open questions, verification done, and exact next steps."
  }
] as const;

const ALL_COMPOSER_SURFACES: readonly ComposerCommandSurface[] = ["chat", "code"];

export function composerCommandSurfaces(
  command: Pick<ComposerCommandDefinition, "surfaces">
): readonly ComposerCommandSurface[] {
  return command.surfaces?.length ? command.surfaces : ALL_COMPOSER_SURFACES;
}

export function composerCommandMatchesSurface(
  command: Pick<ComposerCommandDefinition, "surfaces">,
  surface: ComposerCommandSurface
): boolean {
  return composerCommandSurfaces(command).includes(surface);
}

export function listComposerCommands(
  surface?: ComposerCommandSurface
): ComposerCommandDefinition[] {
  if (!surface) return [...COMPOSER_COMMANDS];
  return COMPOSER_COMMANDS.filter((command) => composerCommandMatchesSurface(command, surface));
}

export function composerCommandById(
  id: string,
  surface?: ComposerCommandSurface
): ComposerCommandDefinition | undefined {
  const normalized = id.trim().replace(/^\//, "").toLowerCase();
  const command = COMPOSER_COMMANDS.find((entry) => entry.id === normalized);
  if (!command) return undefined;
  if (surface && !composerCommandMatchesSurface(command, surface)) return undefined;
  return command;
}

export function composerCommandToHint(command: ComposerCommandDefinition): ComposerCommandHint {
  const surfaces = [...composerCommandSurfaces(command)];
  return {
    id: command.id,
    label: command.label,
    category: command.category,
    ...(command.detail ? { detail: command.detail } : {}),
    ...(command.preferredTool ? { preferredTool: command.preferredTool } : {}),
    ...(command.artifactType ? { artifactType: command.artifactType } : {}),
    instruction: command.instruction,
    source: "builtin",
    surfaces,
    ...(command.control ? { control: true } : {})
  };
}

export function composerCommandFromInput(
  input: string,
  surface?: ComposerCommandSurface
): ComposerCommandHint | undefined {
  const match = input.trim().match(/^\/([a-z][a-z0-9-]*)(?:\s|$)/i);
  if (!match?.[1]) return undefined;
  const command = composerCommandById(match[1], surface);
  // Control commands are executed by handleSlashCommand — never as model intent.
  // `/goal` is a language-free pin (parseGoalPin / composer chip), not a prompt injection.
  if (!command || command.control || command.id === "goal") return undefined;
  return composerCommandToHint(command);
}

/**
 * Language-free /goal pin. `/goal` at the start is a protocol
 * token, not NLP — remaining text is the real user message.
 */
export function parseGoalPin(input: string): { text: string; goal: boolean } {
  const trimmed = input.trim();
  const match = /^\/goal(?:\s+(.*))?$/is.exec(trimmed);
  if (!match) return { text: input, goal: false };
  return { text: (match[1] ?? "").trim(), goal: true };
}

/**
 * Rehydrate a client-supplied hint against the runtime catalog.
 * Builtin metadata (instruction, preferred tool, surfaces) is owned by
 * COMPOSER_COMMANDS — the GUI must not be a second source of truth.
 * Skill hints pass through unchanged.
 */
export function resolveComposerCommandHint(
  hint: ComposerCommandHint | undefined,
  surface?: ComposerCommandSurface
): ComposerCommandHint | undefined {
  if (!hint?.id) return undefined;
  if (hint.source === "skill") return hint;
  if (hint.source === "mcp-prompt") return parseMcpPromptCommand(`/${hint.id}`)?.hint;
  if (hint.source === "command-file") return hint;
  const definition = composerCommandById(hint.id, surface);
  if (!definition || definition.control) return undefined;
  return composerCommandToHint(definition);
}

/**
 * Resolve a harness control slash (`/clear`, `/compact`) from typed input or an
 * explicit palette hint. Controls never become model-facing command context.
 */
export function resolveComposerControlAction(
  input: string,
  explicitHint?: ComposerCommandHint
): ComposerControlAction | undefined {
  const fromHint = explicitHint?.id?.trim().replace(/^\//, "").toLowerCase();
  if (isComposerControlAction(fromHint)) return fromHint;
  if (explicitHint?.control && isComposerControlAction(explicitHint.id)) {
    return explicitHint.id;
  }
  const parsed = parseComposerInput(input);
  return isComposerControlAction(parsed.type) ? parsed.type : undefined;
}

export function stripComposerCommand(input: string, hint?: ComposerCommandHint): string {
  if (!hint?.id) return input;
  const pattern = new RegExp(`^\\s*/${escapeRegExp(hint.id)}(?:\\s+|$)`, "i");
  return input.replace(pattern, "").trim();
}

/**
 * Leads the context of a command the USER invoked (typed `/whiteboard …`, palette
 * pick, skill slash). That is user evidence, not harness steering: the run entry
 * commits it to history in the user's voice, right before the user message —
 * never to the ephemeral tail, where it was demoted to an `informational_note`
 * (suppressed by any dominant control, first under the byte clamp, collapsed into
 * `[TURN CONTROL CONTEXT]`) while `/command` itself was stripped from the text.
 */
export const COMPOSER_COMMAND_SENTINEL = "[MOKUN COMPOSER COMMAND]";

/**
 * Model-facing context for a composer command the user invoked; it opens with
 * `COMPOSER_COMMAND_SENTINEL` (history). The harness never infers a command
 * from prose.
 */
export function buildComposerCommandContext(hint?: ComposerCommandHint): string | undefined {
  if (!hint?.id) return undefined;
  // Prefer catalog definition for builtins so stale GUI payloads cannot drift.
  const definition =
    hint.source === "skill" || hint.source === "mcp-prompt" || hint.source === "command-file"
      ? undefined
      : composerCommandById(hint.id);
  const resolved = definition ? composerCommandToHint(definition) : hint;
  const label = resolved.label ?? hint.id;
  const category = resolved.category ?? "Command";
  const preferredTool = resolved.preferredTool;
  const artifactType = resolved.artifactType;
  const instruction = resolved.instruction;
  const lines = [
    COMPOSER_COMMAND_SENTINEL,
    `Command: /${hint.id} (${label})`,
    `Category: ${category}`,
    resolved.source ? `Source: ${resolved.source}` : undefined,
    resolved.skillId ? `Skill id: ${resolved.skillId}` : undefined,
    preferredTool ? `Preferred tool: ${preferredTool}` : undefined,
    artifactType ? `Preferred output type: ${artifactType}` : undefined,
    resolved.reason ? `Reason: ${resolved.reason}` : undefined,
    instruction ? `Instruction: ${instruction}` : undefined,
    resolved.source === "skill"
      ? "The user invoked this skill for the message that follows. Apply its injected SKILL.md instructions when they are present in the system prompt."
      : resolved.source === "mcp-prompt" || resolved.source === "command-file"
        ? "The user ran this prompt command; the message that follows is its rendered content. Carry it out."
        : "The user typed this command for the message that follows — it is their explicit choice, not a suggestion. Carry it out instead of asking which output they want; take content and details from their message.",
    "[/MOKUN COMPOSER COMMAND]"
  ].filter((line): line is string => Boolean(line));
  return lines.join("\n");
}

export function parseComposerInput(input: string): ParsedComposerAction {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) {
    return { type: "message", payload: trimmed };
  }

  const [rawCommand] = trimmed.slice(1).split(/\s+/);
  const command = rawCommand?.toLowerCase();
  if (command === "clear") {
    return { type: "clear" };
  }
  if (command === "compact") {
    return { type: "compact" };
  }
  return { type: "message", payload: trimmed };
}

/**
 * An MCP prompt template as a slash command — Claude's spelling
 * `/mcp__<server>__<prompt>`. Listed by `listComposerCommands`, rendered by the
 * bridge (`renderPromptCommand`) when the user sends it.
 */
export function mcpPromptCommandHint(prompt: {
  server: string;
  name: string;
  description?: string;
  arguments: string[];
}): ComposerCommandHint {
  return {
    id: `mcp__${prompt.server}__${prompt.name}`,
    label: `${prompt.server}: ${prompt.name}`,
    category: "MCP",
    ...(prompt.description ? { detail: prompt.description } : {}),
    source: "mcp-prompt",
    mcpServer: prompt.server,
    mcpPrompt: prompt.name,
    ...(prompt.arguments.length > 0
      ? { argumentHint: prompt.arguments.map((name) => `[${name}]`).join(" ") }
      : {})
  };
}

const MCP_PROMPT_COMMAND_RE = /^\s*\/mcp__([A-Za-z0-9_-]+?)__([^\s]+)(?:\s+([\s\S]*))?$/;

/** A typed `/mcp__server__prompt words…` → its hint and the words after it. */
export function parseMcpPromptCommand(
  input: string
): { hint: ComposerCommandHint; words: string[] } | undefined {
  const match = MCP_PROMPT_COMMAND_RE.exec(input);
  if (!match) return undefined;
  const [, server, name, rest] = match;
  return {
    hint: mcpPromptCommandHint({ server: server!, name: name!, arguments: [] }),
    words: (rest ?? "").trim().split(/\s+/).filter(Boolean)
  };
}
