/**
 * The presenter view's side panel for a deck page: which slide is shown, the
 * next slide as a small second frame of the same page (the stage follows the
 * address hash), the speaker notes of the shown slide and the time since the
 * presentation started. The shown slide itself stays the one preview frame.
 */

import { useEffect, useState, type JSX } from "react";
import {
  formatElapsed,
  nextSlideSrc,
  slideAt,
  withoutHash,
  type DesignDeckPosition,
  type DesignDeckSlide
} from "../../domain/design-presenter.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { DESIGN_FRAME_SANDBOX } from "./DesignPreviewFrame.js";
import { DesignSlideStepper } from "./DesignSlideStepper.js";

export const PRESENTER_PANEL_WIDTH = 340;

/** Milliseconds since `startedAt`, ticking each second while mounted. */
function useElapsed(startedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  return now - startedAt;
}

type Palette = ReturnType<typeof paletteFor>;

const captionStyle = (palette: Palette) =>
  ({ ...sizeStyle("sectionLabel", "semibold"), color: palette.inkMuted }) as const;

/** The time since the presentation started, with a reset. */
function PresenterClock(props: { mode: ThemeMode }): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const elapsed = useElapsed(startedAt);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={captionStyle(palette)}>{uiText("design.presenter.elapsed")}</span>
      <span
        role="timer"
        aria-label={uiText("design.presenter.elapsed")}
        style={{
          ...sizeStyle("body", "semibold"),
          fontVariantNumeric: "tabular-nums",
          color: palette.ink
        }}
      >
        {formatElapsed(elapsed)}
      </span>
      <span style={{ marginInlineStart: "auto" }}>
        <Button
          mode={mode}
          size="compact"
          variant="secondary"
          onClick={() => setStartedAt(Date.now())}
        >
          {uiText("design.presenter.resetTimer")}
        </Button>
      </span>
    </div>
  );
}

/** The next slide as a second, inert frame of the same page (the stage follows its address hash). */
function NextSlide(props: { mode: ThemeMode; nextSrc: string | null }): JSX.Element {
  const { mode, nextSrc } = props;
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <span style={captionStyle(palette)}>{uiText("design.presenter.nextSlide")}</span>
      <div
        style={{
          position: "relative",
          aspectRatio: "16 / 9",
          borderRadius: radii.control,
          overflow: "hidden",
          border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
          background: palette.windowBackground
        }}
      >
        {nextSrc ? (
          <iframe
            key={withoutHash(nextSrc)}
            src={nextSrc}
            title={uiText("design.presenter.nextSlide")}
            sandbox={DESIGN_FRAME_SANDBOX}
            referrerPolicy="no-referrer"
            tabIndex={-1}
            style={{
              width: "100%",
              height: "100%",
              border: 0,
              background: "#ffffff",
              pointerEvents: "none"
            }}
          />
        ) : (
          <span
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              ...sizeStyle("caption"),
              color: palette.inkMuted
            }}
          >
            {uiText("design.presenter.lastSlide")}
          </span>
        )}
      </div>
    </div>
  );
}

function SlideNotes(props: { mode: ThemeMode; notes: string }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div style={{ display: "grid", gap: 6, flex: 1, minHeight: 0, gridTemplateRows: "auto 1fr" }}>
      <span style={captionStyle(palette)}>{uiText("design.presenter.notes")}</span>
      <div
        tabIndex={0}
        aria-label={uiText("design.presenter.notes")}
        style={{
          overflowY: "auto",
          minHeight: 0,
          whiteSpace: "pre-wrap",
          ...sizeStyle("body"),
          lineHeight: 1.45,
          color: props.notes ? palette.ink : palette.inkMuted
        }}
      >
        {props.notes || uiText("design.presenter.noNotes")}
      </div>
    </div>
  );
}

export function DesignPresenterPanel(props: {
  mode: ThemeMode;
  /** The shown page's frame URL; the next slide is the same URL one slide on. */
  src: string | null;
  deck: DesignDeckPosition | null;
  slides: readonly DesignDeckSlide[];
  onGo: (direction: -1 | 1) => void;
}): JSX.Element {
  const { mode, deck } = props;
  const palette = paletteFor(mode);
  const current = slideAt(props.slides, deck?.index ?? null);
  return (
    <aside
      aria-label={uiText("design.presenter.label")}
      style={{
        width: PRESENTER_PANEL_WIDTH,
        flexShrink: 0,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: 12,
        borderInlineStart: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`,
        background: palette.panelBackground,
        minHeight: 0
      }}
    >
      <DesignSlideStepper mode={mode} deck={deck} onGo={props.onGo} />
      {current?.title ? (
        <span
          title={current.title}
          style={{
            ...sizeStyle("label"),
            color: palette.inkSecondary,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {current.title}
        </span>
      ) : null}
      <PresenterClock mode={mode} />
      <NextSlide mode={mode} nextSrc={nextSlideSrc(props.src, deck)} />
      <SlideNotes mode={mode} notes={current?.notes ?? ""} />
    </aside>
  );
}
