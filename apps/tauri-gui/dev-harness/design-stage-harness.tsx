/**
 * Dev-only page for looking at the Design generating stage: vite dev serves
 * `/dev-harness/design-stage.html`; the production build only takes
 * `index.html`, so this never ships. Query: `theme=light|dark`,
 * `state=stage|source|page`, `t=<seconds>` (the stage's clock offset, default 7),
 * `seed=<n>` (layout order), `step=prepare|write|check` with `change=1` (the progress steps).
 * `stage`: the drawing desk alone. `source`: with the streamed page source.
 * `page`: the real pane — the stage while the turn starts, a draft page that
 * crossfades in once painted, then the finished page crossfading over it.
 * Invented content throughout.
 */

import { useEffect, useState, type JSX } from "react";
import { createRoot } from "react-dom/client";

import { DesignGeneratingStage } from "../src/features/design/DesignGeneratingStage.js";
import { readDesignStage } from "../src/domain/design-progress.js";
import { DesignPreviewPane } from "../src/features/design/DesignPreviewPane.js";
import type { DraftSource } from "../src/features/design/design-generating-source-flow.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const state = params.get("state") ?? "stage";
const offset = Number(params.get("t") ?? 7);
const seed = Number(params.get("seed") ?? 1);
const progress = readDesignStage({
  designStage: { stage: params.get("step"), change: params.get("change") === "1" }
});

document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;height:100vh;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const TAIL = [
  '<section class="hero">',
  "  <h1>Lantern &amp; Loom</h1>",
  "  <p>Hand-dyed wool for slow evenings.</p>",
  '  <a class="cta" href="#shop">Shop the collection</a>',
  "</section>",
  "<style>",
  "  .hero { display: grid; gap: 16px; padding: 64px; }",
  "  .cta { background: #c8641e; color: white; }",
  "</style>"
].join("\n");

const SOURCE: DraftSource = { ref: "artifacts/lantern/index.html", tail: TAIL, chars: 5200 };

/** A page that answers like the page agent: `ready` once up, a `paint` report when probed. */
const AGENT_STUB = `<script>
const send = (m) => parent.postMessage({ mokunDesignPreview: m }, "*");
send({ type: "ready", url: "", title: "", scroll: { x: 0, y: 0 }, viewport: { width: 800, height: 600 } });
addEventListener("message", (e) => {
  if (e.data && e.data.mokunDesignPreviewHost && e.data.mokunDesignPreviewHost.type === "probePaint") {
    send({ type: "paint", state: document.readyState, visible: 3, text: document.body.innerText.length });
  }
});
</script>`;

const fixturePage = (background: string, title: string): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><meta charset="utf-8"><body style="margin:0;font:600 40px system-ui;background:${background};display:grid;place-items:center;height:100vh">${title}${AGENT_STUB}</body>`
  )}`;

const DRAFT = fixturePage("#f4ead8", "Lantern &amp; Loom (draft)");
const FINAL = fixturePage("#e6d3b3", "Lantern &amp; Loom");

function PageDemo(): JSX.Element {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = [1800, 5200, 7600].map((at, index) =>
      window.setTimeout(() => setStep(index + 1), at)
    );
    return () => timers.forEach(window.clearTimeout);
  }, []);
  const src = step === 0 ? null : step < 2 ? DRAFT : FINAL;
  return (
    <DesignPreviewPane
      mode={mode}
      bar={null}
      previewContent={null}
      error={null}
      expanded={false}
      onToggleExpanded={() => undefined}
      generating={{
        working: step < 3,
        step: step === 0 ? "Planning the layout" : "Writing index.html",
        startedAt: Date.now() - 12_000,
        progress,
        chars: step === 0 ? null : 3000,
        source: null
      }}
      frame={
        src
          ? {
              src,
              title: "Lantern & Loom",
              device: "fit",
              zoom: "fit",
              picking: false,
              drafting: step === 1,
              onAgentMessage: () => undefined,
              onPoster: () => undefined
            }
          : null
      }
    />
  );
}

function Harness(): JSX.Element {
  if (state === "page") return <PageDemo />;
  return (
    <div style={{ position: "relative", height: "100%" }}>
      <DesignGeneratingStage
        mode={mode}
        caption="Writing index.html"
        startedAt={Date.now() - 12_000}
        progress={progress}
        source={state === "source" ? SOURCE : null}
        chars={state === "source" ? SOURCE.chars : null}
        seed={seed}
        timeOffset={offset}
      />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
