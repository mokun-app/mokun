/**
 * What fills the preview while the model writes a page: a blueprint desk on
 * which layouts are sketched and morphed into one another (the sketch is
 * `design-generating-sketch.ts`), the three steps with the live line and the
 * elapsed time, and, once the model has streamed some, the page source. One
 * canvas on its own clock; paused while the window is hidden, and under reduced motion it shows
 * the finished sketch at rest. Mirrors Mac `DesignGeneratingStage.swift`.
 */

import { useEffect, useRef, useState, type JSX, type RefObject } from "react";

import { Chip } from "../../ui/primitives/Chip.js";
import type { DesignStage } from "../../domain/design-progress.js";
import { DesignProgressPanel, Elapsed } from "./DesignProgressSteps.js";
import { usePrefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  iconSizes,
  motion,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { pageKind, type PageKind } from "./design-generating-compositions.js";
import { paintScene } from "./design-generating-canvas.js";
import { SourceFlow, type DraftSource } from "./design-generating-source-flow.js";
import { RESTING_TIME, sheetRect, type Size } from "./design-generating-sketch.js";

/** Written characters at which the sketch has caught up with about two thirds of the page. Mirrors Mac. @provenance design */
const PAGE_SCALE = 8000;

export interface DesignGeneratingStageProps {
  mode: ThemeMode;
  /** The runtime's current step label; null when it names none yet. */
  caption: string | null;
  /** When the turn began (ms); the stage's own start when the turn doesn't say. */
  startedAt: number | null;
  /** The step of the design being made; with none the stage shows the live line alone. */
  progress?: DesignStage | null | undefined;
  /** Characters of the page written so far, when the runtime says; drives how much of the sketch is drawn. */
  chars?: number | null;
  /** The streamed end of the page source; the code panel shows once it arrives. */
  source?: DraftSource | null;
  /** The page is on screen underneath: the stage fades out. */
  leaving?: boolean;
  /** The output type the page was asked as; absent or "auto": the neutral sketch. */
  outputType?: string | undefined;
  /** Varies the layout order; random per stage by default. */
  seed?: number;
  /** Seconds added to the stage's clock (screenshots of a later moment). */
  timeOffset?: number;
}

export function DesignGeneratingStage(props: DesignGeneratingStageProps): JSX.Element {
  const { mode, caption, source = null, leaving = false } = props;
  const palette = paletteFor(mode);
  const reduced = usePrefersReducedMotion();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const size = useBoxSize(boxRef);
  const progress = props.progress ?? null;
  const chars = source?.chars ?? props.chars ?? null;
  const build = chars === null ? null : 1 - Math.exp(-chars / PAGE_SCALE);

  const rect = sheetRect(size);
  return (
    <div
      ref={boxRef}
      // The steps announce themselves once per change; the line alone is its own status.
      {...(progress ? {} : statusProps(caption))}
      data-testid="design-generating-stage"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        background: palette.windowBackground,
        opacity: leaving ? 0 : 1,
        transition: reduced ? "none" : `opacity ${motion.fade}`,
        pointerEvents: leaving ? "none" : undefined
      }}
    >
      <DrawingDesk
        mode={mode}
        size={size}
        reduced={reduced}
        build={build}
        source={source}
        seed={props.seed}
        kind={pageKind(props.outputType)}
        timeOffset={props.timeOffset ?? 0}
      />
      {size.width > 0 ? (
        <StageCaption
          mode={mode}
          caption={caption}
          progress={progress}
          startedAt={props.startedAt}
          below={rect.y + rect.height}
          height={size.height}
        />
      ) : null}
    </div>
  );
}

function statusProps(caption: string | null): { role: "status"; "aria-label": string } {
  return {
    role: "status",
    "aria-label": caption
      ? uiText("design.canvas.workingStep", { step: caption })
      : uiText("design.canvas.workingFirst")
  };
}

/** Under the sketch: the three steps, or the live line alone when the runtime names none. */
function StageCaption(props: {
  mode: ThemeMode;
  caption: string | null;
  progress: DesignStage | null;
  startedAt: number | null;
  /** The sketch sheet's lower edge. */
  below: number;
  height: number;
}): JSX.Element {
  const { mode, caption, progress } = props;
  const palette = paletteFor(mode);
  const [appeared] = useState(() => Date.now());
  const since = props.startedAt ?? appeared;
  return (
    <div
      style={{
        position: "absolute",
        left: "50%",
        ...(progress
          ? {
              bottom: 12,
              transform: "translateX(-50%)",
              width: "max-content"
            }
          : {
              top: Math.min(props.below + 34, props.height - 28),
              transform: "translate(-50%, -50%)"
            }),
        maxWidth: "calc(100% - 32px)",
        display: "flex"
      }}
    >
      {progress ? (
        <DesignProgressPanel mode={mode} progress={progress} line={caption} since={since} />
      ) : (
        <Chip
          mode={mode}
          style={{
            background: palette.panelBackground,
            borderRadius: radii.pill,
            boxShadow: `0 4px 12px ${withAlpha(palette.shadowInk, opacity.tint)}`
          }}
        >
          <span
            aria-hidden="true"
            className="cx-pulse"
            style={{
              width: iconSizes.statusDot,
              height: iconSizes.statusDot,
              flexShrink: 0,
              borderRadius: radii.pill,
              background: palette.accent
            }}
          />
          <span
            style={{
              ...sizeStyle("label", "medium"),
              color: palette.ink,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {caption ?? uiText("design.canvas.workingFirst")}
          </span>
          <Elapsed since={since} color={palette.inkMuted} />
        </Chip>
      )}
    </div>
  );
}

/** The element's size, kept current while it resizes. */
function useBoxSize(ref: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

interface DeskProps {
  mode: ThemeMode;
  size: Size;
  reduced: boolean;
  build: number | null;
  source: DraftSource | null;
  seed: number | undefined;
  kind: PageKind;
  timeOffset: number;
}

/** The canvas: live at the display's pace, or the finished sketch at rest. */
function DrawingDesk(props: DeskProps): JSX.Element {
  const { mode, size, reduced, build, source, timeOffset, kind } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const flow = useRef(new SourceFlow());
  const [seed] = useState(() => props.seed ?? Math.floor(Math.random() * 1000));
  const [origin] = useState(() => performance.now());
  const latest = useRef({ build, mode, seed, kind, source, timeOffset, reduced });
  latest.current = { build, mode, seed, kind, source, timeOffset, reduced };
  const clock = (): number => (performance.now() - origin) / 1000 + latest.current.timeOffset;
  const [, redraw] = useState(0);

  useEffect(() => {
    if (source) flow.current.advance(source, clock());
    redraw((n) => n + 1);
  }, [source]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    const ctx = canvas.getContext("2d");
    const scratch = document.createElement("canvas");
    scratch.width = canvas.width;
    scratch.height = canvas.height;
    const layer = scratch.getContext("2d");
    if (!ctx || !layer) return;
    ctx.scale(ratio, ratio);
    layer.scale(ratio, ratio);
    const paint = (): void => {
      const now = latest.current;
      const animated = !now.reduced;
      const name = now.source ? (now.source.ref.split("/").pop() ?? "") : "";
      paintScene(ctx, {
        width: size.width,
        height: size.height,
        time: animated ? clock() : RESTING_TIME,
        seed: now.seed,
        kind: now.kind,
        build: animated ? now.build : null,
        animated,
        mode: now.mode,
        palette: paletteFor(now.mode),
        fileName: name,
        flow: flow.current,
        layer
      });
    };
    paint();
    if (reduced) return;
    let frame = 0;
    const tick = (): void => {
      if (!document.hidden) paint();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [size.width, size.height, reduced, mode, kind]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: size.width,
        height: size.height,
        pointerEvents: "none"
      }}
    />
  );
}
