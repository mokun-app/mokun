/**
 * Two parts of the Design preview bar that are no plain buttons: the page menu drawn as the field
 * that takes the free width (the browser pane's address field look), and the mode switch (the
 * browser pane's segmented control). The bar's order and what folds is the contract's
 * (`ui/actions/ui-bars.ts`).
 */

import type { JSX, RefObject } from "react";
import type { DesignMode } from "../../app/use-design-select.js";
import type { PageFieldTrail } from "../../domain/design-page-field.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { UI_BARS } from "../../ui/actions/ui-bars.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { SegmentedControl, type Segment } from "../../ui/primitives/SegmentedControl.js";
import { chromeFieldStyle } from "../../ui/theme/chrome-field.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  iconSizes,
  paletteFor,
  sizeStyle,
  tileSizes,
  type ThemeMode
} from "../../ui/theme/tokens.js";

/** The words of a field's trailing end: "Slide 3 of 12", or "Scene 2 of 5 · 0:03.2" (the time alone before the first scene). */
export function pageFieldTrailText(trail: PageFieldTrail): string {
  if (trail.kind === "deck") {
    return uiText("design.presenter.position", { current: trail.current, total: trail.total });
  }
  return trail.scene
    ? uiText("designMotion.sceneOf", { ...trail.scene, time: trail.time })
    : trail.time;
}

/**
 * The page field: the shown page's name (a deck's slide title), opening the menu of designs,
 * pages, the board and Blend; at its end a deck's "Slide n of N" with the steps, or a film's scene
 * and time. The label is the button, so the steps beside it are no nested buttons.
 */
export function PageField(props: {
  /** The field's box, measured by the bar so it folds before the name has no room. */
  fieldRef?: RefObject<HTMLDivElement | null> | undefined;
  mode: ThemeMode;
  text: string;
  open: boolean;
  onOpen: (target: HTMLElement) => void;
  trail?: PageFieldTrail | null | undefined;
  /** A deck's previous (-1) and next (1) slide. */
  onStep?: ((direction: -1 | 1) => void) | undefined;
}): JSX.Element {
  const { mode, trail } = props;
  const palette = paletteFor(mode);
  const name = uiText("design.bar.variant", { name: props.text });
  return (
    <div
      ref={props.fieldRef}
      style={{
        ...chromeFieldStyle(mode),
        ...sizeStyle("caption", "semibold"),
        display: "flex",
        alignItems: "center",
        gap: 6,
        flex: 1,
        minWidth: 0
      }}
    >
      <button
        type="button"
        aria-label={name}
        title={name}
        aria-haspopup="menu"
        aria-expanded={props.open}
        onClick={(event) => props.onOpen(event.currentTarget)}
        style={{
          all: "unset",
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          gap: 6,
          flex: 1,
          minWidth: 0,
          height: "100%",
          cursor: "default"
        }}
      >
        <PhosphorGlyph id="stack" size={iconSizes.caption} />
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {props.text}
        </span>
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
          <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
        </span>
      </button>
      {trail ? (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            flexShrink: 0,
            color: palette.inkSecondary,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap"
          }}
        >
          {trail.kind === "deck" ? (
            <ToolbarButton
              mode={mode}
              label={uiText("design.presenter.previous")}
              glyph="caret-left"
              size={tileSizes.xs}
              glyphSize={iconSizes.chevron}
              disabled={!trail.canPrev}
              onClick={() => props.onStep?.(-1)}
            />
          ) : null}
          <span role="status">{pageFieldTrailText(trail)}</span>
          {trail.kind === "deck" ? (
            <ToolbarButton
              mode={mode}
              label={uiText("design.presenter.next")}
              glyph="caret-right"
              size={tileSizes.xs}
              glyphSize={iconSizes.chevron}
              disabled={!trail.canNext}
              onClick={() => props.onStep?.(1)}
            />
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

const MODES = UI_BARS["design.preview"].modes;

/** Edit page, Comment, Try it: one segmented control, with words until the bar says icons only. */
export function ModeSwitch(props: {
  mode: ThemeMode;
  value: DesignMode;
  onChange: (value: DesignMode) => void;
  iconsOnly: boolean;
  disabled: boolean;
  /** Why the modes wait; disables them and is their tooltip. */
  reason?: string | null | undefined;
}): JSX.Element {
  const segments: Segment<DesignMode>[] = MODES.map((id) => {
    const face = uiAction(id);
    return {
      value: id.slice("design.mode.".length) as DesignMode,
      label: face.label,
      glyph: face.glyph,
      ...(props.iconsOnly ? {} : { title: face.label }),
      disabled: props.disabled || Boolean(props.reason),
      ...(props.reason ? { help: props.reason } : {})
    };
  });
  return (
    <SegmentedControl<DesignMode>
      mode={props.mode}
      label={uiText("design.bar.pageMode")}
      value={props.value}
      segments={segments}
      onChange={props.onChange}
    />
  );
}
