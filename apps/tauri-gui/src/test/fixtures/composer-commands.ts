/**
 * Parity fixture for `listComposerCommands` — the Swift offline palette stubs
 * (`ComposerSlashCommand.all`) plus one installed skill, so the slash palette
 * renders its Skill / Create / Analyze / Code sections deterministically.
 */

const code = ["code"];

export const PARITY_COMPOSER_COMMANDS = [
  {
    id: "compact",
    label: "Compact",
    category: "Session",
    detail: "Summarize older context into a bridge now"
  },
  {
    id: "archify",
    label: "archify",
    category: "Skill",
    detail: "Architecture and workflow diagrams as explorable HTML",
    source: "skill",
    skillId: "archify",
    enabled: true
  },
  {
    id: "dashboard",
    label: "Dashboard",
    category: "Create",
    detail: "KPI, ranking, business or operational data",
    artifactType: "dashboard"
  },
  {
    id: "planner",
    label: "Planner",
    category: "Create",
    detail: "Trips, schedules, routes, programs and day plans",
    artifactType: "planner"
  },
  {
    id: "tracker",
    label: "Tracker",
    category: "Create",
    detail: "Habits, fitness, health, goals and progress",
    artifactType: "tracker"
  },
  {
    id: "whiteboard",
    label: "Whiteboard",
    category: "Create",
    detail: "Frames you drag, resize, and annotate",
    artifactType: "whiteboard"
  },
  {
    id: "widget",
    label: "Inline Widget",
    category: "Create",
    detail: "Small native tables, cards, metrics and timelines",
    artifactType: "inline-widget"
  },
  {
    id: "artifact",
    label: "HTML Artifact",
    category: "Create",
    detail: "Generic app, page, prototype or visual output",
    artifactType: "html"
  },
  {
    id: "table",
    label: "Table",
    category: "Analyze",
    detail: "Extract, structure or compare as rows and columns",
    artifactType: "inline-table"
  },
  {
    id: "research",
    label: "Research",
    category: "Analyze",
    detail: "Gather current sources and synthesize findings"
  },
  {
    id: "report",
    label: "Report",
    category: "Create",
    detail: "A designed report page from sources or your own content",
    artifactType: "report",
    surfaces: ["chat"]
  },
  {
    id: "compare",
    label: "Compare",
    category: "Analyze",
    detail: "Tradeoffs, recommendation and compact matrix",
    artifactType: "comparison"
  },
  {
    id: "summarize",
    label: "Summarize",
    category: "Analyze",
    detail: "Condense context into decisions and next actions"
  },
  {
    id: "explain",
    label: "Explain",
    category: "Analyze",
    detail: "Grounded explanation of code, files or concepts"
  },
  {
    id: "plan",
    label: "Plan",
    category: "Analyze",
    detail: "Assumptions, steps, risks and validation"
  },
  {
    id: "review",
    label: "Review",
    category: "Code",
    detail: "Find bugs, risks, regressions and test gaps",
    surfaces: code
  },
  {
    id: "debug",
    label: "Debug",
    category: "Code",
    detail: "Reproduce, inspect evidence, isolate root cause",
    surfaces: code
  },
  {
    id: "fix",
    label: "Fix",
    category: "Code",
    detail: "Narrow repair with verification",
    surfaces: code
  },
  {
    id: "test",
    label: "Test",
    category: "Code",
    detail: "Add or run focused behavior checks",
    surfaces: code
  }
];

/** Qwen-class thinking surface as the runtime declares it (Swift "Think On"). */
export const PARITY_THINKING_VARIANTS = {
  controllable: true,
  levels: [
    { id: "off", label: "Off" },
    { id: "on", label: "On" }
  ],
  defaultLevelId: "on",
  helpText: "Thinking on/off for this model."
};
