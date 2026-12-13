/**
 * Dev-only page for the sub-agent surfaces: transcript rows (running card,
 * finished rows), the inspector Agents panel and its detail, and the cups
 * beside the desk pet. vite dev serves `/dev-harness/sub-agents.html`; the
 * production build only takes `index.html`. Query: `theme=light|dark`.
 * Invented data.
 */

import { useState, type JSX } from "react";
import { createRoot } from "react-dom/client";
import { SubAgentAccordionRow } from "../src/features/chat/SubAgentAccordionRow.js";
import { SubAgentCups } from "../src/features/chat/SubAgentCups.js";
import { CompanionPet } from "../src/features/chat/CompanionPet.js";
import { AgentsPanel } from "../src/features/inspector/AgentsPanel.js";
import { collectSubAgentRuns, readRunStarts } from "../src/domain/sub-agent-runs.js";
import { readActiveSubAgents } from "../src/domain/sub-agents.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const palette = paletteFor(mode);
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;padding:24px;background:${palette.windowBackground};font-family:system-ui,sans-serif`;

const now = Date.now();
const step = (id: string, title: string, subtitle: string, phase: string, ago: number) => ({
  id,
  toolName: "workspace_read",
  title,
  subtitle,
  icon: "read",
  phase,
  startedAt: now - ago,
  ...(phase === "running" ? {} : { completedAt: now - ago + 1500 })
});
const steps = (last: string) => [
  step("s1", "Read", "planner/beds.py", "completed", 70_000),
  step("s2", "Searched the project", "watering_slot", "completed", 60_000),
  step("s3", last === "running" ? "Reading" : "Read", "planner/schedule.py", last, 3_000)
];
const run = (order: number, record: Record<string, unknown>) => ({
  id: `r${order}`,
  order,
  role: "system",
  text: "",
  createdAt: now - 1_000_000 + order,
  subAgentRun: record
});
const messages = [
  run(1, {
    agentId: "Cortado",
    name: "Cortado",
    icon: "cortado",
    spawnToolCallId: "c1",
    agentType: "explore",
    title: "Review the watering planner for bugs",
    brief:
      "Read-only review of the garden planner's watering module. Do not edit files. Report findings with file and line.",
    status: "running",
    startedAt: now - 77_000,
    activity: "Reading planner/schedule.py",
    steps: steps("running"),
    usage: { promptTokens: 145_000, completionTokens: 3_200 }
  }),
  run(2, {
    agentId: "Bombon",
    name: "Bombon",
    icon: "bombon",
    spawnToolCallId: "c2",
    agentType: "explore",
    title: "Check the seed catalog importer",
    brief: "Check the importer.",
    status: "running",
    startedAt: now - 41_000,
    activity: "Searching for CSV encodings",
    steps: []
  }),
  run(3, {
    agentId: "Latte",
    name: "Latte",
    icon: "latte",
    spawnToolCallId: "c3",
    agentType: "general",
    title: "Fix the frost-date lookup",
    brief: "Fix it and run the tests.",
    status: "completed",
    startedAt: now - 900_000,
    endedAt: now - 296_000,
    steps: steps("completed"),
    report:
      "Fixed: the frost-date lookup used the northern hemisphere table for every garden.\n\n1. planner/frost.py:42 picks the table by latitude now.\n2. Added a test for a southern garden.\n\nAll 38 planner tests pass.",
    usage: { promptTokens: 412_000, completionTokens: 9_100 }
  }),
  run(4, {
    agentId: "Lungo",
    name: "Lungo",
    icon: "lungo",
    spawnToolCallId: "c4",
    agentType: "general",
    title: "Migrate the harvest log",
    brief: "Migrate.",
    status: "failed",
    startedAt: now - 600_000,
    endedAt: now - 240_000,
    steps: []
  }),
  run(5, {
    agentId: "Ristretto",
    name: "Ristretto",
    icon: "ristretto",
    spawnToolCallId: "c5",
    agentType: "explore",
    title: "Scan the docs for dead links",
    brief: "Scan.",
    status: "interrupted",
    startedAt: now - 100_000,
    endedAt: now - 60_000,
    steps: []
  })
];
const roster = readActiveSubAgents([
  {
    id: "Cortado",
    name: "Cortado",
    icon: "cortado",
    type: "explore",
    status: "running",
    goal: "Review the watering planner for bugs",
    currentAction: "Reading planner/schedule.py"
  },
  {
    id: "Bombon",
    name: "Bombon",
    icon: "bombon",
    type: "explore",
    status: "running",
    goal: "Check the seed catalog importer",
    currentAction: "Searching for CSV encodings"
  }
]);
const runs = collectSubAgentRuns(messages, roster, now);
const starts = readRunStarts(messages);

const panel = {
  width: 300,
  height: 620,
  background: palette.panelBackground,
  borderRadius: 12,
  overflow: "hidden"
} as const;

function Page(): JSX.Element {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div style={{ display: "flex", gap: 32, alignItems: "flex-start" }}>
      <div style={{ width: 640, display: "flex", flexDirection: "column", gap: 24 }}>
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 10
          }}
        >
          {starts.map((start) => (
            <SubAgentAccordionRow
              key={start.id}
              mode={mode}
              chatFontSize={14}
              inRail
              block={{
                kind: "subAgent",
                key: `sa_${start.id}`,
                name: start.subAgentRun!.name,
                start,
                content: [],
                end: null
              }}
              {...(roster.find((agent) => agent.id === start.subAgentRun!.agentId)
                ? {
                    roster: roster.find((agent) => agent.id === start.subAgentRun!.agentId)!,
                    liveAction:
                      roster.find((agent) => agent.id === start.subAgentRun!.agentId)!
                        .currentAction ?? ""
                  }
                : {})}
            />
          ))}
        </ul>
        <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 24 }}>
          <CompanionPet mood="working" cups={<SubAgentCups mode={mode} runs={runs} />} />
        </div>
      </div>
      <div style={panel}>
        <AgentsPanel mode={mode} runs={runs} selectedId={null} onSelect={setSelected} />
      </div>
      <div style={panel}>
        <AgentsPanel
          mode={mode}
          runs={runs}
          selectedId={selected ?? "Latte"}
          onSelect={setSelected}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Page />);
