/**
 * Dev-only page for looking at chat diagrams: vite dev serves
 * `/dev-harness/mermaid.html`; the production build only takes `index.html`,
 * so this never ships. Query: `theme=light|dark`, `width=<px>` of the answer
 * column (default 730), `height=<px>` of the scrolling chat viewport.
 * Invented diagrams.
 */

import { createRoot } from "react-dom/client";
import { MermaidBlock } from "../src/features/chat/mermaid/MermaidBlock.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const width = Number(params.get("width") ?? 730);
const height = Number(params.get("height") ?? 700);

document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const tall = `flowchart TD
  A[User sends message] --> B{Has attachment?}
  B -->|yes| C[Attachment plane]
  B -->|no| D[Prompt build]
  C --> D
  D --> E[Provider call]
  E --> F{Tool call?}
  F -->|yes| G[Run tool] --> E
  F -->|no| H[Final answer]`;

const wide = `flowchart LR
  A[Client request] --> B[Gateway] --> C[Auth service] --> D[Session store] --> E[Agent loop] --> F[Tool executor] --> G[Sandbox] --> H[File system] --> I[Checkpoint] --> J[Response stream]`;

const sequence = `sequenceDiagram
  participant U as User
  participant G as Mac GUI
  participant R as Runtime
  participant L as LLM server
  participant T as Tool host
  U->>G: Send prompt
  G->>R: IPC chat.send
  R->>L: completion request
  L-->>R: tool_call read_file
  R->>T: execute read_file
  T-->>R: file contents
  R->>L: continue
  L-->>R: final answer
  R-->>G: stream tokens
  G-->>U: render
  Note over R,L: streamed`;

const broken = "flowchart TD\n  A --> ((bogus";

createRoot(document.getElementById("root")!).render(
  <div style={{ height, overflowY: "auto", padding: "24px 0" }} data-chat-scroller="">
    <div style={{ width, margin: "0 auto" }}>
      <p style={{ color: paletteFor(mode).ink }}>An answer with diagrams.</p>
      <MermaidBlock mode={mode} code={tall} />
      <MermaidBlock mode={mode} code={wide} />
      <MermaidBlock mode={mode} code={sequence} />
      <MermaidBlock mode={mode} code={broken} />
      <p style={{ color: paletteFor(mode).ink }}>Closing words.</p>
    </div>
  </div>
);
