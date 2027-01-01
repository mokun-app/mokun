/**
 * `contracts/turn-presentation-wire.json` holds one message presentation and one rail step with
 * every field set. The `Required<>` annotations make a new wire field a type error here until the
 * fixture carries it; the native Kit decodes the same file (`PresentationWireContractTests`).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  BrowserStepCard,
  BrowserStepCardStep,
  BrowserStepCardTarget,
  BrowserStepFacts
} from "../../contracts/browser-step-card.js";
import type {
  ChapterPresentation,
  EmailDraftPresentation,
  FollowUpsPresentation,
  PlacePresentation,
  PlacesPresentation,
  SideTaskPresentation
} from "../../contracts/presentation-cards.js";
import type {
  FileChangeStat,
  McpAppStepBinding,
  MessagePresentation,
  StepDesignDraft,
  StepPhrases,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { TurnStepTodo } from "../../contracts/turn-group-types.js";

const phrases = {
  title: { key: "step.read", args: { file: "plan.md" } },
  subtitle: { key: "text", args: { text: "beds" } },
  summary: { key: "text", args: { text: "Read plan.md" } },
  outcome: { key: "text", args: { text: "12 lines" } },
  activity: { key: "text", args: { text: "Reading" } },
  body: { key: "text", args: { text: "Done" } },
  actions: [{ key: "text", args: { text: "opened" } }]
} satisfies Required<StepPhrases>;

const fileChange = {
  path: "beds/plan.md",
  additions: 2,
  deletions: 1
} satisfies Required<FileChangeStat>;

const mcpApp = {
  serverId: "garden",
  toolName: "show_beds",
  resourceUri: "ui://garden/beds"
} satisfies Required<McpAppStepBinding>;

const detail = { facts: [{ label: "Lines", value: "12" }] };

/** Everything but the store-only `mcpApp.result`, which the light wire drops. */
type WireMessage = Required<Omit<MessagePresentation, "mcpApp">> & { mcpApp: McpAppStepBinding };

const place = {
  name: "Seed depot",
  address: "1 Example Lane",
  note: "Back door",
  searchQuery: "Seed depot 1 Example Lane",
  appleMapsUrl: "https://maps.apple.com/?q=seed",
  googleMapsUrl: "https://maps.google.com/?q=seed"
} satisfies Required<PlacePresentation>;

const message = {
  kind: "tool",
  phase: "completed",
  title: "Read plan.md",
  subtitle: "beds",
  summary: "Read plan.md",
  outcome: "12 lines",
  tone: "warning",
  phrases,
  icon: "read",
  argsPreview: '{"path":"beds/plan.md"}',
  targetPath: "beds/plan.md",
  targetPaths: ["beds/plan.md", "beds/water.md"],
  mcpServer: "Garden",
  command: "cat beds/plan.md",
  program: "cat",
  query: "leeks",
  subAgentId: "agent-1",
  startedAt: 1000,
  completedAt: 2000,
  thinkingDurationMs: 300,
  additions: 2,
  deletions: 1,
  fileChanges: [fileChange],
  countsInDiff: true,
  diff: "@@ -1 +1 @@\n-peas\n+leeks",
  actions: ["opened"],
  writtenFiles: ["artifacts/plan.md"],
  mcpApp,
  detail,
  outline: true,
  chapter: { title: "Beds", summary: "North side" } satisfies Required<ChapterPresentation>,
  sideTask: {
    title: "Water",
    summary: "Check the hose.",
    prompt: "Check the hose",
    status: "started",
    sessionId: "session-1"
  } satisfies Required<SideTaskPresentation>,
  emailDraft: {
    to: ["gardener@example.com"],
    cc: ["helper@example.com"],
    bcc: ["archive@example.com"],
    subject: "Leeks",
    body: "They are up.",
    mailtoUrl: "mailto:gardener@example.com",
    editedAt: 3000
  } satisfies Required<EmailDraftPresentation>,
  followUps: { suggestions: ["And the chard?"] } satisfies Required<FollowUpsPresentation>,
  places: {
    title: "Supplies",
    region: "North",
    places: [place]
  } satisfies Required<PlacesPresentation>
} satisfies WireMessage;

const step = {
  id: "step-1",
  kind: "tool",
  phase: "running",
  title: "Browsing",
  summary: "Browsing",
  subtitle: "localhost",
  outcome: "1 page",
  tone: "warning",
  phrases,
  icon: "browser",
  reasoning: "Look at the page",
  toolCallId: "call-1",
  toolName: "browser",
  outline: true,
  messageId: "message-1",
  argsPreview: '{"url":"http://localhost:5173/"}',
  targetPath: "beds/plan.md",
  targetPaths: ["beds/plan.md", "beds/water.md"],
  mcpServer: "Garden",
  resolvedPath: "/work/beds/plan.md",
  resolvedAccess: "write",
  command: "npm test",
  program: "npm",
  subAgentId: "agent-1",
  todo: { id: "todo-1", content: "Plant leeks" } satisfies Required<TurnStepTodo>,
  activity: "Loading",
  liveOutput: "ready",
  shellTaskId: "shell_1",
  detail,
  startedAt: 1000,
  completedAt: 2000,
  thinkingDurationMs: 300,
  additions: 2,
  deletions: 1,
  fileChanges: [fileChange],
  countsInDiff: true,
  diff: "@@ -1 +1 @@\n-peas\n+leeks",
  actions: ["opened"],
  mcpApp,
  designDraft: {
    ref: "artifacts/beds/beds.html",
    revision: 2,
    startedAt: 1500,
    visible: true,
    chars: 40
  } satisfies Required<StepDesignDraft>,
  browser: {
    label: { key: "text", args: { text: "Opened" } },
    url: "http://localhost:5173/",
    tabId: "tab-1",
    engine: "chrome",
    browserName: "Example Browser",
    image: "shots/1.png",
    foldedInto: "step-0",
    card: {
      stepIds: ["step-1"],
      phase: "running",
      count: 2,
      host: "localhost:5173",
      title: "Browser · localhost:5173 · 2 steps",
      titlePhrase: [{ key: "text", args: { text: "Browser" } }],
      steps: [
        {
          stepId: "step-1",
          label: "Opened",
          labelPhrase: { key: "text", args: { text: "Opened" } },
          phase: "running"
        } satisfies Required<BrowserStepCardStep>
      ],
      show: {
        url: "http://localhost:5173/",
        tabId: "tab-1"
      } satisfies Required<BrowserStepCardTarget>,
      ownBrowser: "Example Browser",
      ownBrowserPhrase: { key: "text", args: { text: "Example Browser" } },
      image: "shots/1.png"
    } satisfies Required<BrowserStepCard>
  } satisfies Required<BrowserStepFacts>
} satisfies Required<TurnStepSnapshot>;

const fixture = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/turn-presentation-wire.json", import.meta.url),
    "utf8"
  )
) as unknown;

describe("contracts/turn-presentation-wire.json", () => {
  it("is the fully set wire form of MessagePresentation and TurnStepSnapshot", () => {
    expect(fixture).toEqual({ description: expect.any(String), message, step });
  });
});
