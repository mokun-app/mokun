import { describe, expect, it } from "vitest";

import { withAgentWireText } from "../agent/agent-runs/agent-wire-text.js";
import type { AgentInboxRunWire, AgentsStatusWire } from "../agent/agent-runs/agent-run-wire.js";
import type { AgentSummaryWire } from "../agent/agent-runs/agents-wire.js";
import { redactReasonForCompanion } from "./companion-agents-projection.js";
import { projectIpcResultForTier } from "./companion-projection.js";
import { localizeActionResult } from "./localized-state.js";

// Invented locations; the folder names carry spaces, as real ones on a computer do.
const FOLDER = "/Users/me/Client Folder/intake";
const WINDOWS = "C:\\Users\\me\\Client Folder\\intake";
const HOME = "~/Client Folder/notes.md";
const MODEL = "/Users/me/Client Folder/local.gguf";
const LEAK = /Users|Client|intake/u;

/** Every string (and key) of an answer, wherever it sits. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)]);
}

/** The order an action answers a phone in: the runtime's sentences, the projection, the header's language. */
function phone(method: string, result: unknown, locale: string): unknown {
  const worded = withAgentWireText(method, result, "en");
  const projected = projectIpcResultForTier(method, "companion", worded);
  return localizeActionResult(method, projected, locale);
}

function expectNoPath(value: unknown): void {
  expect(strings(value).filter((text) => LEAK.test(text))).toEqual([]);
}

const PROBLEMS = [
  { code: "needs_trust" as const, subject: FOLDER },
  { code: "folder_missing" as const, subject: FOLDER },
  { code: "folder_unreadable" as const, subject: WINDOWS },
  { code: "script_not_granted" as const, subject: `python3 "${FOLDER}/run.py"` },
  { code: "model_unreachable" as const, subject: MODEL },
  { code: "model_no_endpoint" as const, subject: WINDOWS }
];

const PENDING = [
  {
    kind: "folder" as const,
    dueSince: "2026-05-04T08:00:00.000Z",
    attempts: 2,
    nextAttemptAt: "2026-05-04T08:05:00.000Z",
    reason: `folder_missing:${FOLDER}; b; model_unreachable:${MODEL}`
  },
  {
    kind: "schedule" as const,
    dueSince: "2026-05-04T08:00:00.000Z",
    attempts: 1,
    nextAttemptAt: "2026-05-04T08:05:00.000Z",
    reason: `the tool could not open ${FOLDER}/list.txt`
  }
];

const AGENT: AgentSummaryWire = {
  name: "digest",
  title: "Digest",
  projectId: "p1",
  homeProjectId: null,
  homeProjectName: null,
  callable: false,
  description: `Sorts what lands in ${FOLDER}`,
  prompt: `Read ${FOLDER}`,
  source: "project",
  readOnly: false,
  path: `${FOLDER}/.mokun/agents/digest.md`,
  tools: [`Read(${FOLDER})`],
  model: { provider: "llamacpp", id: MODEL },
  triggers: [{ kind: "folder", path: FOLDER, pattern: "*.pdf", summary: "New *.pdf" }],
  grants: [`Read(/${FOLDER}/**)`],
  grantLabels: [{ rule: `Read(/${FOLDER}/**)`, label: `Read ${FOLDER}` }],
  grantLastUsedAt: { [`Read(/${FOLDER}/**)`]: 1 },
  grantSuggestions: [
    { rule: `Read(/${FOLDER}/**)`, basis: "folder", count: 3, examples: [`${FOLDER}/a.txt`] }
  ],
  notifyMode: "always",
  paused: false,
  waiting: false,
  status: "needs_fix",
  didNotRun: { code: "folder_missing", subject: FOLDER, at: 1 },
  pending: PENDING,
  session: "new",
  deliver: [],
  skills: [],
  mode: "script",
  script: `cat "${FOLDER}/a.txt"`,
  diagnostics: PROBLEMS,
  trustDigest: "d1"
};

const RUN: AgentInboxRunWire = {
  sessionId: "s1",
  hasChat: false,
  agent: "digest",
  title: "Digest",
  projectId: "p1",
  trigger: "schedule",
  startedAt: 1,
  status: "blocked",
  notifies: true,
  unread: true,
  problem: true,
  reason: `could not write ${FOLDER}/out.md`,
  deliveryError: `EACCES: permission denied, open '${FOLDER}/out.md'`,
  problems: PROBLEMS,
  wouldDo: [{ tool: "Bash", label: `rm ${FOLDER}`, rule: `Bash(rm ${FOLDER})`, argsSummary: HOME }],
  usedGrants: [`Read(/${FOLDER}/**)`],
  neededGrants: [`Edit(/${FOLDER}/**)`]
};

const STATUS: AgentsStatusWire = {
  waiting: [
    {
      sessionId: "s1",
      agent: "digest",
      title: "Digest",
      projectId: "p1",
      toolName: "shell_exec",
      toolLabel: `running: rm ${FOLDER}`,
      reason: `This writes outside the project: ${FOLDER}/out.md and ${WINDOWS} and ${HOME}`,
      rememberRule: `Bash(rm ${FOLDER})`,
      askId: "c1",
      dryRun: { argsSummary: `${FOLDER}/plan.md` }
    }
  ],
  unreadCount: 1,
  paused: false,
  nextRuns: [],
  agents: [
    {
      name: "digest",
      title: "Digest",
      projectId: "p1",
      paused: false,
      diagnostics: PROBLEMS,
      pending: PENDING,
      didNotRun: { code: "model_unreachable", subject: MODEL, at: 1 }
    }
  ],
  keepAlive: true,
  workspace: FOLDER,
  triggerDiagnostics: [
    {
      agent: "digest",
      title: "Digest",
      projectId: "p1",
      code: "folder_unwatchable",
      subject: FOLDER,
      detail: `EPERM: ${FOLDER}`,
      message: `Cannot watch ${FOLDER}`
    }
  ],
  tray: { waiting: [], agents: [], pausedAll: false }
};

describe("what a phone reads of the agents methods", () => {
  for (const locale of ["en", "de"]) {
    it(`names no folder of the computer (${locale})`, () => {
      const answers: Array<[string, unknown]> = [
        [
          "listAgents",
          {
            success: true,
            agents: [AGENT],
            diagnostics: [{ path: FOLDER, source: "project", message: `bad ${FOLDER}` }]
          }
        ],
        ["listAgentInbox", { success: true, runs: [RUN, { ...RUN, status: "failed" }] }],
        ["getAgentsStatus", STATUS],
        [
          "runAgent",
          {
            success: false,
            error: `The folder ${FOLDER} does not exist.`,
            blocked: { problems: PROBLEMS }
          }
        ]
      ];
      for (const method of [
        "listAgents",
        "listAgentInbox",
        "runAgent",
        "setAgentPaused",
        "setAgentsPaused"
      ]) {
        answers.push([
          method,
          { success: false, error: `ENOENT: no such file or directory, open ${FOLDER}/a.md` }
        ]);
      }
      for (const [method, result] of answers) expectNoPath(phone(method, result, locale));
    });
  }

  it("says a refused start in the problems' own path-free words", () => {
    const answer = phone(
      "runAgent",
      { success: false, error: "x", blocked: { problems: PROBLEMS.slice(1, 2) } },
      "en"
    ) as { error: string; blocked: { problems: Array<{ text: string }> } };
    expect(answer.error).toBe(answer.blocked.problems[0]!.text);
    expect(answer.error).toBe("A folder the automation watches is missing or unreadable.");
  });

  it("keeps a model or connection name, and an error that names no location", () => {
    const answer = phone(
      "runAgent",
      {
        success: false,
        blocked: { problems: [{ code: "model_unreachable", subject: "vendor/model-7b" }] }
      },
      "en"
    ) as { error: string };
    expect(answer.error).toContain("vendor/model-7b");
    expect(phone("setAgentPaused", { success: false, error: 'No agent "x"' }, "en")).toEqual({
      success: false,
      error: 'No agent "x"'
    });
    expect(redactReasonForCompanion("read/write and / or fine")).toBe("read/write and / or fine");
  });
});
