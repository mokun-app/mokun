/**
 * Dev-only page for the body face of the transcript: an invented Code or Chat exchange
 * (user bubble, folded rail, answer with heading, list, code block and inline code, composer).
 * vite dev serves `/dev-harness/prose-face.html`. Query: `surface=code|chat`, `theme=light|dark`,
 * `size=<chatFontSize>` (default: the chat default; a given size is stored as the chat font preference).
 */

import type { JSX } from "react";
import { createRoot } from "react-dom/client";
import { ChatSurfaceContext, type ChatSurface } from "../src/features/chat/chat-surface.js";
import { patchChatAppearancePrefs } from "../src/features/chat/chat-appearance-prefs.js";
import { ComposerTextArea } from "../src/features/chat/ComposerTextArea.js";
import { MessageRows } from "../src/features/chat/MessageRows.js";
import { ProseFaceContext, proseFaceFor } from "../src/features/chat/prose-face.js";
import { TurnSteps } from "../src/features/chat/TurnSteps.js";
import { withGroups } from "../src/test/fixtures/turn-groups.js";
import { paletteFor, typeScale, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const surface: ChatSurface = params.get("surface") === "chat" ? "chat" : "code";
const requested = Number(params.get("size"));
const chatFontSize =
  Number.isFinite(requested) && requested > 0 ? requested : typeScale.chatDefault;
if (params.has("size")) patchChatAppearancePrefs({ chatFontSize });
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;padding:24px 0;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const T0 = 1_700_000_000_000;
const steps = [
  {
    id: "a1",
    title: "Gelesen",
    summary: "planner/beds.py",
    icon: "read",
    toolName: "workspace_read"
  },
  {
    id: "a2",
    title: "Bearbeitet",
    summary: "planner/schedule.py",
    icon: "write",
    toolName: "workspace_edit",
    additions: 42,
    deletions: 11
  },
  {
    id: "a3",
    title: "Ausgeführt",
    summary: "pytest tests/",
    icon: "terminal",
    toolName: "shell_exec"
  }
].map((step, index) => ({
  ...step,
  kind: "tool",
  phase: "completed",
  toolCallId: `call-${step.id}`,
  startedAt: T0 + index * 4000,
  completedAt: T0 + index * 4000 + 3000
}));
const railTurn = withGroups(
  { turnId: "prose-face", startedAt: T0, steps },
  {
    chips: [
      { phrase: { key: "collapse.worked" }, text: "Worked 12s" },
      { phrase: { key: "explore.read" }, text: "Explored 1 file" },
      { phrase: { key: "edit.files" }, text: "Edited 1 file" }
    ]
  }
);

const ANSWER = [
  "Ich habe den Planer angepasst: `next_free_slot()` überspringt jetzt Beete, deren Bodenfeuchte über dem Schwellwert liegt, und trägt den verpassten Termin ins nächste freie Fenster ein.",
  "## Was sich geändert hat",
  "- `schedule.py` prüft den Frost vor dem Verschieben des Termins.\n- `beds.py` liefert die Bodenfeuchte jetzt als `float` statt als `str`.\n- Die Tests in `tests/test_schedule.py` decken beide Fälle ab.",
  "```python\ndef next_free_slot(bed, after):\n    for slot in bed.slots(after):\n        if not slot.frost and bed.moisture < THRESHOLD:\n            return slot\n    return None\n```",
  "Alle 38 Tests laufen durch. Als Nächstes könnte ich die Frostwarnung an den Kalender hängen, soll ich das tun?"
].join("\n\n");

const base = { order: 1, createdAt: T0 };
const exchange = [
  {
    ...base,
    id: "u1",
    role: "user",
    text: "Der Gießplan überspringt manchmal Beete, die nass sind. Kannst du das beheben?"
  }
];
const answer = [{ ...base, id: "a1", order: 3, role: "assistant", text: ANSWER }];

function Harness(): JSX.Element {
  return (
    <ChatSurfaceContext.Provider value={surface}>
      <ProseFaceContext.Provider value={proseFaceFor(surface)}>
        <div style={{ width: 760, margin: "0 auto" }}>
          <MessageRows mode={mode} chatFontSize={chatFontSize} messages={exchange} />
          <div style={{ padding: "0 20px" }}>
            <TurnSteps mode={mode} live={false} turn={railTurn} />
          </div>
          <MessageRows mode={mode} chatFontSize={chatFontSize} messages={answer} />
          <div
            style={{
              margin: "16px 20px 0",
              borderRadius: 16,
              background: paletteFor(mode).panelBackground,
              boxShadow: `inset 0 0 0 1px ${paletteFor(mode).border}`
            }}
          >
            <ComposerTextArea
              mode={mode}
              value="Ja, bitte häng die Frostwarnung an den Kalender."
              placeholder=""
              fontSize={chatFontSize}
              face={proseFaceFor(surface)}
              disabled={false}
              onChange={() => undefined}
              onKeyDown={() => undefined}
            />
          </div>
        </div>
      </ProseFaceContext.Provider>
    </ChatSurfaceContext.Provider>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<Harness />);
