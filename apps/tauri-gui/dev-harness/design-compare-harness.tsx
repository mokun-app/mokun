/**
 * Dev-only page for looking at the Design compare view with two live pages, each running the real
 * page agent: `/dev-harness/design-compare.html`. Query: `theme=light|dark`,
 * `dialog=1` (the "Second version" dialog). Invented content throughout.
 */

import { useState, type JSX } from "react";
import { createRoot } from "react-dom/client";

import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../../../packages/runtime/src/tools/design-preview-agent-bundle.generated.js";
import {
  DesignCompareView,
  type DesignCompareColumn
} from "../src/features/design/DesignCompareView.js";
import { DesignSecondVersionDialog } from "../src/features/design/DesignSecondVersionDialog.js";
import { createCompareSync, type CompareSide } from "../src/features/design/design-compare-sync.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;height:100vh;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;

const page = (title: string, ground: string, sections: number): string => {
  const body = Array.from(
    { length: sections },
    (_, index) =>
      `<section style="height:420px;padding:48px;box-sizing:border-box;border-bottom:1px solid #0002"><h2>${title} ${index + 1}</h2><p>Hand-dyed wool for slow evenings.</p></section>`
  ).join("");
  const html = `<!doctype html><html style="scroll-behavior:smooth"><head><meta charset="utf-8"><title>${title}</title><script>${DESIGN_PREVIEW_AGENT_BUNDLE}</script></head><body style="margin:0;background:${ground};font:18px system-ui">${body}</body></html>`;
  return URL.createObjectURL(new Blob([html], { type: "text/html" }));
};

const PAGES: Record<CompareSide, { name: string; src: string }> = {
  a: { name: "Lantern & Loom", src: page("Lantern", "#f4ead8", 6) },
  b: { name: "Lantern & Loom, wide grid", src: page("Wide grid", "#dfe8e4", 11) }
};

const nothing = (): void => undefined;

function Harness(): JSX.Element {
  const [sync] = useState(createCompareSync);
  const [asking, setAsking] = useState(params.get("dialog") === "1");
  const [columns] = useState(() => {
    const column = (side: CompareSide): DesignCompareColumn => ({
      name: PAGES[side].name,
      frame: {
        src: PAGES[side].src,
        onPoster: (post) => sync.attach(side, post),
        onAgentMessage: (message) => {
          if (message.type === "ready") sync.ready(side);
          if (message.type === "scroll") sync.scrolled(side, message.share);
          if (message.type === "deck") sync.deck(side, message.index, message.total);
        }
      },
      error: null,
      onReload: nothing,
      onContinue: nothing
    });
    return { a: column("a"), b: column("b") };
  });
  return (
    <div style={{ position: "relative", height: "100vh" }}>
      <DesignCompareView
        mode={mode}
        device="fit"
        zoom="fit"
        a={columns.a}
        b={columns.b}
        combineWaits={null}
        onCombine={nothing}
        onClose={nothing}
      />
      {asking ? (
        <DesignSecondVersionDialog
          mode={mode}
          onCreate={() => setAsking(false)}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
