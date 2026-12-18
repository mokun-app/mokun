/**
 * Platform window controls for the frameless window, chosen by the
 * capability plane (never sniffed here):
 * - Windows: 46 px caption buttons flush top-right that span the whole title
 *   bar, so their Fluent 10 px glyphs sit on the line of the bar's other
 *   buttons (as Windows 11 apps with a tall title bar draw them); neutral
 *   hover, #C42B1C close hover with a white glyph.
 * - Linux: libadwaita-style 24 px circular buttons with 12 px gaps.
 * - macOS (Tauri dev builds + parity captures): 12 px traffic lights at the
 *   Swift window's x 16/38/60 positions, glyphs revealed on group hover.
 * Outside the webview the handlers are inert (`windowControls()` is null).
 */

import type { CSSProperties, JSX } from "react";
import { useEffect, useState } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import {
  subscribeMaximized,
  windowControls,
  type WindowControls as NativeControls
} from "../../infrastructure/tauri/window-chrome.js";
import { motion, paletteFor, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";

type Kind = "minimize" | "maximize" | "close";

const INERT: NativeControls = { minimize: () => {}, toggleMaximize: () => {}, close: () => {} };

const LABELS: Record<Kind, string> = {
  minimize: uiText("shell.window.minimize"),
  maximize: uiText("shell.window.toggleSize"),
  close: uiText("shell.window.close")
};

function useControls(): { controls: NativeControls; maximized: boolean } {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => subscribeMaximized(setMaximized), []);
  return { controls: windowControls() ?? INERT, maximized };
}

function run(controls: NativeControls, kind: Kind): void {
  if (kind === "minimize") controls.minimize();
  else if (kind === "maximize") controls.toggleMaximize();
  else controls.close();
}

/** Windows 11 caption glyphs (Segoe Fluent geometry, 10 px, 1 px stroke). */
function FluentGlyph({ kind, maximized }: { kind: Kind; maximized: boolean }): JSX.Element {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1 } as const;
  return (
    <svg aria-hidden="true" width={10} height={10} viewBox="0 0 10 10">
      {kind === "minimize" ? <path d="M0 5.5h10" {...common} /> : null}
      {kind === "maximize" && !maximized ? (
        <rect x={0.5} y={0.5} width={9} height={9} rx={1} {...common} />
      ) : null}
      {kind === "maximize" && maximized ? (
        <>
          <rect x={0.5} y={2.5} width={7} height={7} rx={1} {...common} />
          <path d="M2.5 2.5V1.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" {...common} />
        </>
      ) : null}
      {kind === "close" ? <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" {...common} /> : null}
    </svg>
  );
}

/** libadwaita symbolic glyphs (16 px box, 12 px drawing). */
function AdwaitaGlyph({ kind, maximized }: { kind: Kind; maximized: boolean }): JSX.Element {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round"
  } as const;
  return (
    <svg aria-hidden="true" width={16} height={16} viewBox="0 0 16 16">
      {kind === "minimize" ? <path d="M4.5 11.5h7" {...common} /> : null}
      {kind === "maximize" ? (
        <rect
          x={maximized ? 5 : 4.25}
          y={maximized ? 5 : 4.25}
          width={maximized ? 6 : 7.5}
          height={maximized ? 6 : 7.5}
          rx={1.5}
          {...common}
        />
      ) : null}
      {kind === "close" ? <path d="M5 5l6 6M11 5l-6 6" {...common} /> : null}
    </svg>
  );
}

export function WindowControls({
  mode,
  platform,
  fixedSize = false
}: {
  mode: ThemeMode;
  platform: DesktopPlatform;
  /** A window that cannot change size (first-run onboarding) offers no maximize button. */
  fixedSize?: boolean;
}): JSX.Element {
  const { controls, maximized } = useControls();
  if (platform === "macos") return <TrafficLights controls={controls} />;
  const palette = paletteFor(mode);
  const kinds: Kind[] = fixedSize ? ["minimize", "close"] : ["minimize", "maximize", "close"];
  if (platform === "windows") {
    return (
      <div
        role="group"
        aria-label={uiText("shell.window.controls")}
        style={{ display: "flex", height: SHELL_METRICS.titlebarHeight }}
      >
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-label={
              kind === "maximize" && maximized ? uiText("shell.window.restore") : LABELS[kind]
            }
            title={
              kind === "maximize" && maximized ? uiText("shell.window.restoreDown") : undefined
            }
            onClick={() => run(controls, kind)}
            className={kind === "close" ? "cx-caption cx-caption-close" : "cx-caption"}
            style={
              {
                width: 46,
                height: SHELL_METRICS.titlebarHeight,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                color: palette.ink,
                borderRadius: 0,
                transition: `background ${motion.quick}, color ${motion.quick}`,
                "--cx-caption-hover": withAlpha(palette.ink, mode === "dark" ? 0.09 : 0.06),
                "--cx-caption-press": withAlpha(palette.ink, mode === "dark" ? 0.06 : 0.04)
              } as CSSProperties
            }
          >
            <FluentGlyph kind={kind} maximized={maximized} />
          </button>
        ))}
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-label={uiText("shell.window.controls")}
      style={{ display: "flex", alignItems: "center", gap: 12 }}
    >
      {kinds.map((kind) => (
        <button
          key={kind}
          type="button"
          aria-label={LABELS[kind]}
          onClick={() => run(controls, kind)}
          className="cx-adw-control"
          style={
            {
              width: 24,
              height: 24,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              color: palette.ink,
              background: "var(--cx-adw-idle)",
              transition: `background ${motion.quick}`,
              "--cx-adw-idle": withAlpha(palette.ink, 0.1),
              "--cx-adw-hover": withAlpha(palette.ink, 0.16),
              "--cx-adw-press": withAlpha(palette.ink, 0.26)
            } as CSSProperties
          }
        >
          <AdwaitaGlyph kind={kind} maximized={maximized} />
        </button>
      ))}
    </div>
  );
}

const TRAFFIC: Record<Kind, { fill: string; stroke: string; glyph: string }> = {
  close: { fill: "#FF5F57", stroke: "#E2463F", glyph: "M4 4l4 4M8 4l-4 4" },
  minimize: { fill: "#FEBC2E", stroke: "#E1A116", glyph: "M3.5 6h5" },
  maximize: { fill: "#28C840", stroke: "#14AE2B", glyph: "M4 8V4.5h3.5M8 4v3.5H4.5" }
};

function TrafficLights({ controls }: { controls: NativeControls }): JSX.Element {
  const order: Kind[] = ["close", "minimize", "maximize"];
  return (
    <div
      role="group"
      aria-label={uiText("shell.window.controls")}
      className="cx-traffic"
      style={{ display: "flex", alignItems: "center", gap: 10 }}
    >
      {order.map((kind) => (
        <button
          key={kind}
          type="button"
          aria-label={LABELS[kind]}
          onClick={() => run(controls, kind)}
          style={{
            width: 12,
            height: 12,
            borderRadius: "50%",
            background: TRAFFIC[kind].fill,
            boxShadow: `inset 0 0 0 0.5px ${TRAFFIC[kind].stroke}`,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: "rgba(0, 0, 0, 0.55)"
          }}
        >
          <svg aria-hidden="true" width={12} height={12} viewBox="0 0 12 12">
            <path d={TRAFFIC[kind].glyph} fill="none" stroke="currentColor" strokeWidth={1.1} />
          </svg>
        </button>
      ))}
    </div>
  );
}
