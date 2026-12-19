/**
 * Dev-only page for the tool rail: a folded group, open groups of beats (a thought and the calls it
 * led to; beats folded behind "N earlier steps"), the live group's one-line header (`live`), the same
 * group opened with a streaming thought (`live-open`), a lone streaming thought, and the one-form groups: `live-start`
 * (thinking, no call yet), `live-one` (one call running), `done-one` (a finished single call), `done-thought`
 * (a finished thought only). vite dev serves `/dev-harness/rail.html`;
 * the production build only takes `index.html`. Query: `scene=folded|open|open-folded|live|live-open|commands|thinking|live-start|live-one|done-one|done-thought|own-browser`,
 * `theme=light|dark`. Invented data.
 */

import type { JSX } from "react";
import { createRoot } from "react-dom/client";
import { readChatMessage, type ChatMessage } from "../src/domain/presentation.js";
import type { BrowserStepCardView } from "../src/domain/presentation-browser-step.js";
import { BrowserStepCard } from "../src/features/chat/BrowserStepCard.js";
import { StepDetailProvider } from "../src/features/chat/step-detail-host.js";
import { turnGroupExpansion } from "../src/features/chat/turn-group-expansion.js";
import { TurnSteps } from "../src/features/chat/TurnSteps.js";
import { withGroups } from "../src/test/fixtures/turn-groups.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const scene = params.get("scene") ?? "folded";
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;padding:24px 0;background:${paletteFor(mode).panelBackground};font-family:system-ui,sans-serif`;

const T0 = 1_700_000_000_000;
let clock = T0;
interface Spec {
  id: string;
  title: string;
  summary: string;
  icon: string;
  toolName?: string;
  seconds?: number;
  additions?: number;
  deletions?: number;
  running?: boolean;
  /** A finished thought that leads the call. */
  thought?: string;
  facts?: { label: string; value: string }[];
  output?: { preview: string; truncated: boolean; command: string; exitCode?: number };
}

function toThought(spec: Spec): Record<string, unknown>[] {
  if (!spec.thought) return [];
  return [
    {
      id: `th-${spec.id}`,
      kind: "thinking",
      phase: "completed",
      title: "Thought",
      summary: "…",
      icon: "memory",
      reasoning: spec.thought,
      startedAt: clock,
      completedAt: clock
    }
  ];
}

function toStep(spec: Spec): Record<string, unknown> {
  const startedAt = clock;
  clock += (spec.seconds ?? 2) * 1000;
  return {
    id: spec.id,
    kind: "tool",
    phase: spec.running ? "running" : "completed",
    title: spec.title,
    summary: spec.summary,
    icon: spec.icon,
    toolName: spec.toolName ?? "workspace_read",
    toolCallId: `call-${spec.id}`,
    ...(spec.summary ? { subtitle: spec.summary } : {}),
    startedAt,
    ...(spec.running ? { activity: spec.summary } : { completedAt: clock }),
    ...(spec.additions ? { additions: spec.additions } : {}),
    ...(spec.deletions ? { deletions: spec.deletions } : {})
  };
}

function toolMessage(spec: Spec): ChatMessage[] {
  if (!spec.facts && !spec.output) return [];
  const message = readChatMessage({
    id: `m-${spec.id}`,
    order: 1,
    role: "tool",
    text: "",
    toolCallId: `call-${spec.id}`,
    presentation: {
      kind: "tool",
      phase: "completed",
      title: spec.title,
      summary: "",
      icon: spec.icon,
      detail: { facts: spec.facts, output: spec.output }
    }
  });
  return message ? [message] : [];
}

const worked = (text: string) => ({ phrase: { key: "collapse.worked" }, text });
const chip = (key: string, text: string) => ({ phrase: { key }, text });

const folded: Spec[] = [
  {
    id: "a1",
    title: "Read",
    summary: "planner/beds.py",
    icon: "read",
    facts: [{ label: "Lines", value: "212" }]
  },
  { id: "a2", title: "Searched the project", summary: "watering_slot", icon: "search", seconds: 4 },
  {
    id: "a3",
    title: "Edited",
    summary: "planner/schedule.py",
    icon: "write",
    toolName: "workspace_edit",
    seconds: 9,
    additions: 42,
    deletions: 11
  },
  {
    id: "a4",
    title: "Created",
    summary: "planner/frost.py",
    icon: "write",
    toolName: "workspace_write",
    seconds: 14,
    additions: 197
  },
  {
    id: "a5",
    title: "Ran",
    summary: "pytest tests/",
    icon: "terminal",
    toolName: "shell_exec",
    seconds: 38
  }
];
const open: Spec[] = [
  {
    id: "b1",
    thought:
      "Start by reading the planner so the frost rule lands in the right place. The schedule builder already skips wet beds, so the new rule can reuse its slot search instead of adding a second pass.",
    title: "Updated the to-do list",
    summary: "",
    icon: "todo",
    toolName: "update_todo_list",
    seconds: 1
  },
  {
    id: "b2",
    title: "Read",
    summary: "planner/beds.py",
    icon: "read",
    seconds: 3,
    facts: [
      { label: "Lines", value: "212" },
      { label: "Path", value: "planner/beds.py" }
    ]
  },
  {
    id: "b3",
    thought:
      "Both files read cleanly. The frost module does not exist yet, so I create it with the threshold check and hand the slot search back to the scheduler.",
    title: "Created",
    summary: "planner/frost.py",
    icon: "write",
    toolName: "workspace_write",
    seconds: 14,
    additions: 197,
    facts: [{ label: "Lines", value: "197" }]
  }
];
const many: Spec[] = [
  ...Array.from(
    { length: 7 },
    (_, index): Spec => ({
      id: `c${index}`,
      thought: `Module ${index} needs a look before the schedule can change: its slot search decides how the frost rule applies to the beds that follow.`,
      title: index % 3 === 0 ? "Edited" : "Read",
      summary: `planner/module_${index}.py`,
      icon: index % 3 === 0 ? "write" : "read",
      toolName: index % 3 === 0 ? "workspace_edit" : "workspace_read",
      seconds: 3 + index,
      ...(index % 3 === 0 ? { additions: 12 + index, deletions: 3 } : {})
    })
  ),
  {
    id: "c9",
    title: "Running",
    summary: "pytest tests/",
    icon: "terminal",
    toolName: "shell_exec",
    running: true
  }
];

/** Opened shell rows: a wrapped command with short output, a long script that failed, a one-liner. */
const commands: Spec[] = [
  {
    id: "d1",
    title: "Check whether the leaf model can be downloaded",
    summary: "",
    icon: "terminal",
    toolName: "shell_exec",
    output: {
      preview:
        "HTTP/2 403\ncontent-type: text/plain\n\n---\nhttps://registry.example.org/@garden/seed-tools/-/seed-tools-1.4.0.tgz",
      truncated: false,
      command:
        "curl -sIL --max-time 20 https://storage.example.org/garden-models/leaf_landmarker/float16/1/leaf_landmarker.task | head -12; echo '---'; npm view @garden/seed-tools dist.tarball 2>&1 | tail -2"
    }
  },
  {
    id: "d2",
    title: "Counts the packets per bed",
    summary: "",
    icon: "terminal",
    toolName: "shell_exec",
    output: {
      preview: Array.from(
        { length: 9 },
        (_, index) => `bed ${index + 1}: 12 packets, 3 missing`
      ).join("\n"),
      truncated: true,
      command: `python3 - <<'PY'\n${Array.from(
        { length: 12 },
        (_, index) => `print('bed', ${index + 1}, count(${index + 1}))`
      ).join("\n")}\nPY`,
      exitCode: 2
    }
  },
  {
    id: "d3",
    title: "Lists the beds folder",
    summary: "",
    icon: "terminal",
    toolName: "shell_exec",
    output: { preview: "north\nsouth", truncated: false, command: "ls planner/beds" }
  }
];

const REASONING = Array.from(
  { length: 20 },
  (_, index) =>
    `Step ${index + 1}: the watering planner should skip a bed whose soil probe reads above the threshold, then carry the missed slot into the next free window before it checks frost.`
).join("\n");

/** Browser cards of the user's own browser beside one of the pane. */
function browserCard(extra: Partial<BrowserStepCardView>): BrowserStepCardView {
  return {
    stepIds: ["e1", "e2"],
    phase: "completed",
    count: 2,
    title: "Browser",
    steps: [
      { stepId: "e1", label: "looking at open tabs", phase: "completed" },
      { stepId: "e2", label: "reading the page", phase: extra.phase ?? "completed" }
    ],
    ...extra
  };
}

const browserCards: BrowserStepCardView[] = [
  browserCard({ ownBrowser: "Google Chrome" }),
  browserCard({ ownBrowser: "Microsoft Edge", host: "garden.example", phase: "running" }),
  browserCard({ host: "localhost:5173", show: { url: "http://localhost:5173/fair" } })
];

/** Groups of fewer than two calls: the same header line and shut beats as any other group. */
function oneFormScene(): JSX.Element | null {
  const thought = (phase: string, extra: Record<string, unknown> = {}) => ({
    id: "th1",
    kind: "thinking",
    phase,
    title: phase === "running" ? "Thinking" : "Thought",
    summary: "…",
    icon: "memory",
    reasoning: "The frost rule belongs next to the slot search, so I read the scheduler first.",
    startedAt: T0 - 7_000,
    ...extra
  });
  const read = (phase: string) => ({
    id: "r1",
    kind: "tool",
    phase,
    title: phase === "running" ? "Reading" : "Read",
    summary: "planner/beds.py",
    subtitle: "planner/beds.py",
    icon: "read",
    toolName: "workspace_read",
    toolCallId: "call-r1",
    startedAt: T0 - 3_000,
    ...(phase === "running" ? { activity: "planner/beds.py" } : { completedAt: T0 })
  });
  const steps: Record<string, Record<string, unknown>[]> = {
    "live-start": [thought("running", { startedAt: Date.now() - 4_000 })],
    "live-one": [read("running")],
    "done-one": [read("completed")],
    "done-thought": [thought("completed", { thinkingDurationMs: 7_000, completedAt: T0 })]
  };
  const picked = steps[scene];
  if (!picked) return null;
  const live = scene.startsWith("live");
  const turn = withGroups({ turnId: scene, startedAt: T0, steps: picked });
  return <TurnSteps mode={mode} live={live} turn={turn} />;
}

function Scene(): JSX.Element {
  if (scene === "own-browser") {
    return (
      <ul style={{ display: "grid", gap: 16, margin: 0, padding: 0, listStyle: "none" }}>
        {browserCards.map((card, index) => (
          <BrowserStepCard key={index} mode={mode} card={card} chatFontSize={14} />
        ))}
      </ul>
    );
  }
  const hydrate = (
    specs: Spec[],
    header: Parameters<typeof withGroups>[1],
    live: boolean,
    openGroup: boolean
  ) => {
    clock = T0;
    const steps = specs.flatMap((spec) => [...toThought(spec), toStep(spec)]);
    const turn = withGroups({ turnId: scene, startedAt: T0, steps }, header);
    const group = (turn.groups[0] as { id: string }).id;
    if (openGroup) turnGroupExpansion.rememberChoice(`${scene}:${group}`, true, live);
    return { turn, messages: specs.flatMap(toolMessage) };
  };
  if (scene === "live" || scene === "live-open") {
    const picked = hydrate(
      many,
      { chips: [chip("explore.read", "Explored 4 files"), chip("edit.files", "Edited 3 files")] },
      true,
      scene === "live-open"
    );
    const group = (picked.turn.groups[0] as { id: string }).id;
    if (scene === "live") turnGroupExpansion.rememberChoice(`${scene}:${group}`, false, true);
    let turn = picked.turn;
    if (scene === "live-open") {
      const steps = [
        ...(picked.turn.steps as Record<string, unknown>[]).slice(0, -1),
        {
          id: "th-live",
          kind: "thinking",
          phase: "running",
          title: "Thinking",
          summary: "…",
          icon: "memory",
          startedAt: T0
        }
      ];
      turn = withGroups({ turnId: scene, startedAt: T0, steps });
      turnGroupExpansion.rememberChoice(
        `${scene}:${(turn.groups[0] as { id: string }).id}`,
        true,
        true
      );
    }
    return (
      <StepDetailProvider messages={picked.messages}>
        <TurnSteps
          mode={mode}
          live
          turn={turn}
          {...(scene === "live-open" ? { streamingReasoning: REASONING } : {})}
        />
      </StepDetailProvider>
    );
  }
  const oneForm = oneFormScene();
  if (oneForm) return oneForm;
  if (scene === "thinking") {
    const turn = withGroups({
      turnId: "thinking",
      startedAt: T0,
      steps: [
        {
          id: "t1",
          kind: "thinking",
          phase: "running",
          title: "Thinking",
          summary: "…",
          icon: "memory",
          startedAt: T0
        }
      ]
    });
    return <TurnSteps mode={mode} live turn={turn} streamingReasoning={REASONING} />;
  }
  const picked =
    scene === "commands"
      ? hydrate(commands, { chips: [chip("explore.commands", "3 commands")] }, false, true)
      : scene === "open"
        ? hydrate(
            open,
            { chips: [worked("Worked 21s"), chip("explore.read", "Explored 1 file")] },
            false,
            true
          )
        : scene === "open-folded"
          ? hydrate(
              many,
              {
                chips: [
                  chip("explore.read", "Explored 4 files"),
                  chip("edit.files", "Edited 3 files")
                ]
              },
              true,
              true
            )
          : hydrate(
              folded,
              {
                chips: [
                  worked("Worked 3m 57s"),
                  chip("explore.read", "Explored 2 files"),
                  chip("edit.files", "Edited 2 files")
                ]
              },
              false,
              false
            );
  return (
    <StepDetailProvider messages={picked.messages}>
      <TurnSteps mode={mode} live={scene === "open-folded"} turn={picked.turn} />
    </StepDetailProvider>
  );
}

const frame = document.getElementById("root") as HTMLElement;
frame.style.cssText = "width:760px;margin:0 auto";
createRoot(frame).render(<Scene />);
