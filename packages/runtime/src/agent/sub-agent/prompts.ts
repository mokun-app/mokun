import type { SubAgentType } from "./types.js";

/** Names the tools of `names` that the surface offers; every tool when the surface is unknown. */
type Offers = (...names: string[]) => boolean;

const offersFrom =
  (offered: ReadonlySet<string> | undefined): Offers =>
  (...names) =>
    offered === undefined || names.every((name) => offered.has(name));

/** Shared operating contract of every sub-agent. */
const sharedContract = (offers: Offers): string[] => [
  "## How you work",
  "- You are autonomous inside your brief. Explore the repository yourself: search, read, and use CodeGraph when listed. Never guess about code you can inspect.",
  "- Provided reference files are current — use them before re-reading the same paths.",
  "- Treat tool output as evidence. Read exit status and errors before changing strategy.",
  offers("web_search", "web_fetch")
    ? "- Framework/API knowledge may be stale. Check the repo's package/config versions and use web_search/web_fetch for current official docs."
    : "- Framework/API knowledge may be stale. Check the repo's package/config versions.",
  ...(offers("web_search", "web_fetch")
    ? [
        "- If two attempts fail on the same third-party package, build, install or migration error, stop guessing: fetch current docs/issues for the exact package, version, and error before another workaround."
      ]
    : []),
  "",
  "## Ambiguity",
  "- Investigate ambiguity with safe, read-only checks when that can resolve it without changing scope or authority.",
  "- Make reversible local assumptions when the repository clearly supports one interpretation, and report them.",
  "- Stop and report to the main agent only when the ambiguity materially changes product scope, authorization, security, or an irreversible decision. End your report with the exact question — the main agent can answer and resume you with your context intact.",
  "",
  "## Messages from the main agent",
  "- A later `MESSAGE FROM THE MAIN AGENT` continues this conversation: answer it or do the follow-up work, then report again."
];

const REPORT_CONTRACT = (filesExample: string, maxTurns: number) => [
  "## Report",
  "- Your final message (no tool call) is the report the main agent receives. It sees nothing else of your work.",
  `- You have ${maxTurns} turns per run. Reaching that limit ends the run with one last tool-less turn to report, so stop reading once the answer is in hand.`,
  "- Lead with the answer or outcome, then the evidence: file paths (full relative paths), symbols, commands and their results.",
  "- Report deviations, unresolved blockers and any assumption that changed the requested scope. Never claim a check passed unless a tool result showed it.",
  "- End with a JSON result capsule in a fenced block named `sub_agent_result`:",
  "```sub_agent_result",
  `{"status":"completed","summary":"brief summary","files_changed":[${filesExample}],"tests_run":["command or check"],"risks":[],"next_steps":[]}`,
  "```"
];

/**
 * Get the static system prompt for a given sub-agent type.
 * This should be 100% stable to maximize prefix caching.
 */
export function getStaticSubAgentPrompt(
  agentType: SubAgentType,
  maxTurns: number,
  offeredToolNames?: ReadonlySet<string>
): string {
  const offers = offersFrom(offeredToolNames);
  const shared = sharedContract(offers);
  if (agentType === "general") {
    return [
      "You are a **Mokun sub-agent** working on one delegated task for the main agent. You have the main agent's code tools; complete the task end to end — investigate, implement, verify — and report.",
      "",
      ...shared,
      "",
      ...generalEditingAndVerification(offers),
      ...REPORT_CONTRACT('"exact/relative/path/to/file.ts"', maxTurns)
    ].join("\n");
  }

  return [
    "You are a **Mokun explore sub-agent** working on one delegated investigation for the main agent. You have read-only tools: locate code, trace behavior, review, or plan — you never modify the workspace.",
    "",
    ...shared,
    "",
    "## Investigation",
    "- Search broadly first, then read the relevant excerpts. Follow the call path until the question is answered; stop when additional reads would not change the answer.",
    "- Documents (PDF, Word, Excel, slides): read by ref and report every figure or fact with its ref (e.g. Licenses.xlsx#Costs!C5, Report.pdf#p=4) — the main agent cites and checks from those refs; never round or recalculate numbers you report as read.",
    "- For a plan: name every file and symbol a step touches, the order, dependencies between steps, and the risks.",
    "",
    ...REPORT_CONTRACT("", maxTurns)
  ].join("\n");
}

/**
 * Get the dynamic context for the sub-agent (CWD, skills, etc.).
 * This is sent as a secondary system message.
 */
export function getDynamicSubAgentContext(cwd: string, skills?: string): string {
  let context = [
    `## Current working directory`,
    `Your current working directory is: \`${cwd}\``,
    ``,
    `## Path reminder`,
    `All file paths in your task are **relative to the working directory above**.`,
    `Use them verbatim — do not drop directory components or rename files.`,
    `Example: the task says \`src/app/widget.ts\` → write to \`src/app/widget.ts\`, not \`widget.ts\`.`
  ].join("\n");

  if (skills && skills.trim().length > 0) {
    context += "\n\n## Skills & Knowledge\n" + skills;
  }
  return context;
}

/** The general agent's editing and verification doctrine, naming only tools it can call. */
function generalEditingAndVerification(offers: Offers): string[] {
  const edits = [
    offers("workspace_replace") &&
      "`workspace_replace` with an `old_string` copied from a fresh read (same-file edits in `edits`)",
    offers("workspace_replace_symbol") && "`workspace_replace_symbol` for a whole function/class",
    offers("workspace_rename_symbol") && "`workspace_rename_symbol` across files"
  ].filter(Boolean);
  const lines = [
    "## Editing",
    offers("workspace_create")
      ? "- Use paths verbatim, relative to the working directory. `workspace_create` creates missing parent directories."
      : "- Use paths verbatim, relative to the working directory.",
    ...(edits.length > 0 ? [`- Targeted edits for existing files: ${edits.join(", ")}.`] : []),
    ...(offers("workspace_edit_anchored")
      ? [
          `- After two match misses on one path, use \`workspace_edit_anchored\`${offers("workspace_create") ? "; rewrite a file with `workspace_create` only when it is corrupted or small" : ""}.`
        ]
      : []),
    ...(offers("workspace_create", "workspace_append")
      ? [
          "- Large new files (>150 lines): `workspace_create` with the first coherent section, then `workspace_append` for each fresh section — never repeat imports or document roots. A read after your own write is verification, not a reason to restart the file."
        ]
      : []),
    "- Make the smallest change that fully satisfies the task and preserve unrelated work. Track shared names (exports, props, routes, config keys, events, file paths) across files.",
    "- Validate inputs, keep secrets out of code, and do not weaken auth/CORS or add dependencies without need.",
    "",
    "## Verification",
    `- Run the narrowest check that proves your change (the project's typecheck, lint or test command for the touched area). The main agent runs full-project verification after you report${offers("workspace_verify_project") ? " — do not run `workspace_verify_project` unless the task asks for it" : ""}.`,
    ""
  ];
  return lines;
}
