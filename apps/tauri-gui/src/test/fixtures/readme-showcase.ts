/**
 * README screenshot fixtures (`?parity=1&fixture=readme`): an invented code
 * workspace and an invented research chat, so the published screenshots show
 * nothing from a real session.
 */

import { withGroups } from "./turn-groups.js";
import { emptySessionSnapshot, toolStep, type FixtureSnapshot } from "./agent-state.js";

export const README_WORKSPACE = "/Users/dev/Developer/lantern-api";

export const README_TREE = [
  ".mokun/",
  "docs/",
  "docs/retry-policy.md",
  "src/",
  "src/client/",
  "src/client/payments-client.ts",
  "src/client/retry.ts",
  "src/client/retry.test.ts",
  "src/server/",
  "src/server/routes.ts",
  "src/server/health.ts",
  "AGENTS.md",
  "package.json",
  "README.md",
  "tsconfig.json"
];

const MODEL = "Qwen3.6-35B-A3B-Q8_0.gguf";

const workspace = {
  workspaceRoot: README_WORKSPACE,
  workspaceSummary: `${README_TREE.filter((p) => !p.endsWith("/")).length} on disk`,
  activeModel: MODEL,
  availableModels: [MODEL]
};

const day = (hour: number, minute: number): number => new Date(2026, 9, 14, hour, minute).getTime();

/** `[id, title, [d, h, m] | null, messages]` — newest first. */
function catalogRows(
  rows: ReadonlyArray<readonly [string, string, readonly [number, number, number] | null, number]>
): unknown[] {
  return rows.map(([id, title, at, messageCount]) => ({
    id,
    title,
    updatedAt: at ? new Date(2026, 9, at[0], at[1], at[2]).getTime() : Date.now(),
    messageCount
  }));
}

export const README_CODE_CATALOG = catalogRows([
  ["s-retry", "Fix the flaky retry test in the payments client", null, 9],
  ["s-health", "Add a /health endpoint with a dependency check", [13, 17, 5], 14],
  ["s-docs", "Document the retry policy", [12, 9, 40], 6],
  ["s-ci", "Speed up the CI test job", [10, 15, 20], 11]
]);

export const README_CHAT_CATALOG = catalogRows([
  ["s-notes", "Compare note-taking apps for university", null, 3],
  ["s-trip", "Three days in Lisbon on a budget", [13, 18, 30], 5],
  ["s-sourdough", "Why is my sourdough dense?", [12, 8, 15], 7],
  ["s-budget", "Sketch a monthly budget from this CSV", [10, 20, 45], 4]
]);

const CODE_ANSWER = [
  "The test was flaky because `retryWithBackoff` read the wall clock, so the jittered delay sometimes",
  "pushed the third attempt past the test's 50 ms budget. I made the clock injectable and the test now",
  "uses a fake one.",
  "",
  "**What changed**",
  "",
  "- `src/client/retry.ts` — `retryWithBackoff` takes an optional `{ sleep, random }` pair instead of",
  "  calling `setTimeout` / `Math.random` directly.",
  "- `src/client/retry.test.ts` — the test drives a fake `sleep` and asserts the exact delays",
  "  (`100, 200, 400`).",
  "",
  "```ts",
  "export async function retryWithBackoff<T>(",
  "  task: () => Promise<T>,",
  "  { attempts = 4, sleep = defaultSleep, random = Math.random }: RetryOptions = {}",
  "): Promise<T> {",
  "  // …",
  "}",
  "```",
  "",
  "**Checked**",
  "",
  "1. `npm run typecheck` — clean",
  "2. `npm test -- retry` — 6 passed, 0 failed (ran the file 50× in a loop, no flake)"
].join("\n");

export function readmeCodeSnapshot(sessionId = "s-retry"): FixtureSnapshot {
  const at = day(9, 41);
  return {
    ...emptySessionSnapshot(sessionId),
    ...workspace,
    messages: [
      {
        id: "u1",
        order: 1,
        role: "user",
        text: "The retry test in the payments client fails about one run in ten. Find out why and fix it.",
        createdAt: at
      },
      {
        id: "a1",
        order: 2,
        role: "assistant",
        text: CODE_ANSWER,
        createdAt: at + 74_000,
        turnPresentation: withGroups({
          turnId: "turn-1",
          startedAt: at + 1_000,
          collapseSummary: "Explored 3 files, edited 2 files, ran 3 commands",
          steps: [
            toolStep("s1", { title: "Read", summary: "retry.test.ts" }),
            toolStep("s2", { title: "Read", summary: "retry.ts" }),
            toolStep("s3", {
              icon: "search",
              title: "Searched",
              summary: "setTimeout in src/"
            }),
            toolStep("s4", {
              icon: "write",
              title: "Edited",
              summary: "src/client/retry.ts"
            }),
            toolStep("s5", {
              icon: "write",
              title: "Edited",
              summary: "src/client/retry.test.ts"
            }),
            toolStep("s6", {
              icon: "terminal",
              title: "Checked the types",
              program: "npm"
            }),
            toolStep("s7", {
              icon: "terminal",
              title: "Ran the retry tests",
              program: "npm"
            })
          ]
        })
      }
    ]
  };
}

const CHAT_ANSWER = [
  "I compared the three apps on the things that matter for lectures: capture speed, search, and",
  "whether your notes stay readable outside the app.",
  "",
  "| | **Quill** | **Marginalia** | **Plainfile** |",
  "| --- | --- | --- | --- |",
  "| Capture | Fast, typed + ink | Slower, rich blocks | Instant, plain text |",
  "| Search | Full text + handwriting | Full text | Full text (grep-fast) |",
  "| Sync | Cloud account | Cloud account | Any folder |",
  "| Export | PDF, Markdown | Markdown, HTML | Already Markdown |",
  "| Price | Free tier, €4 / mo | €8 / mo | One-time €19 |",
  "",
  "**Recommendation:** start with *Plainfile* if you want notes you can still open in ten years, and",
  "add Quill only if handwriting matters. Marginalia is the nicest to look at, but it is the hardest",
  "to leave."
].join("\n");

export function readmeChatSnapshot(sessionId = "s-notes"): FixtureSnapshot {
  const at = day(8, 22);
  return {
    ...emptySessionSnapshot(sessionId),
    ...workspace,
    workspaceRoot: "/Users/dev/Library/Application Support/mokun/Chat Workspace",
    workspaceSummary: "",
    messages: [
      {
        id: "u1",
        order: 1,
        role: "user",
        text: "Compare Quill, Marginalia and Plainfile for taking notes at university. I care about search and not getting locked in.",
        createdAt: at
      },
      {
        id: "a1",
        order: 2,
        role: "assistant",
        text: CHAT_ANSWER,
        createdAt: at + 96_000,
        citations: [
          { url: "https://example.com/quill/pricing", title: "Quill pricing" },
          { url: "https://example.org/marginalia/export", title: "Marginalia export guide" },
          { url: "https://example.net/plainfile", title: "Plainfile documentation" }
        ],
        turnPresentation: withGroups({
          turnId: "turn-1",
          startedAt: at + 1_000,
          collapseSummary: "Searched the web 3 times, read 3 pages",
          steps: [
            toolStep("s1", {
              icon: "search",
              title: "Searched the web",
              summary: "Quill pricing and export"
            }),
            toolStep("s2", {
              icon: "search",
              title: "Searched the web",
              summary: "Marginalia export formats"
            }),
            toolStep("s3", {
              icon: "search",
              title: "Searched the web",
              summary: "Plainfile sync folder"
            })
          ]
        })
      }
    ]
  };
}
