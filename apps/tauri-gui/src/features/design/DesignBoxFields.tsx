/**
 * Edit mode's box controls: padding and margin (one value, or one per side),
 * corner radius, gap and display. The picked element reports computed pixels;
 * a value the fields cannot show as a number (auto, a percentage, calc())
 * stays untouched until the user types a pixel value over it. Every change
 * goes through the same live style preview and Save as text and color.
 */

import { Fragment, useState, type CSSProperties, type JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import {
  BOX_SIDES,
  boxPixels,
  boxSidesDiffer,
  boxValue,
  displayChoices,
  firstBoxPixels,
  parseBoxSides,
  withBoxSide,
  type BoxSide
} from "../../domain/design-box.js";
import type { EditControl } from "../../domain/design-edit-view.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { paletteFor, radii, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

/** The look of a number field of the box controls, in the panel and in the bar's popovers. */
export function designFieldStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    boxSizing: "border-box",
    borderRadius: radii.textField,
    border: `1px solid ${palette.borderSoft}`,
    background: palette.panelBackground,
    color: palette.ink,
    font: "inherit",
    ...sizeStyle("caption"),
    padding: "4px 6px"
  };
}

const SIDE_LABEL: Record<BoxSide, () => string> = {
  top: () => uiText("design.box.top"),
  right: () => uiText("design.box.right"),
  bottom: () => uiText("design.box.bottom"),
  left: () => uiText("design.box.left")
};

/** A computed number as the field shows it: at most one decimal. */
const shownPixels = (value: number): number => Math.round(value * 10) / 10;

/**
 * A pixel field: shows the number, writes `Npx` for what is typed (empty text clears nothing); a value
 * nobody typed is never written back.
 */
function PixelInput(props: {
  label: string;
  value: number | null;
  min?: number;
  placeholder?: string;
  style: CSSProperties;
  onChange: (css: string) => void;
}): JSX.Element {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="number"
      aria-label={props.label}
      title={props.label}
      min={props.min ?? 0}
      max={999}
      step={1}
      value={typed ?? (props.value === null ? "" : shownPixels(props.value))}
      placeholder={props.placeholder ?? "–"}
      onBlur={() => setTyped(null)}
      onChange={(event) => {
        setTyped(event.target.value);
        if (event.target.value === "") return;
        props.onChange(boxValue(Number(event.target.value), props.min ?? 0));
      }}
      style={props.style}
    />
  );
}

/** Padding or margin: one field for all sides, or one per side. */
function SidesRow(props: {
  mode: ThemeMode;
  title: string;
  property: "padding" | "margin";
  edit: DesignEdit;
  field: CSSProperties;
}): JSX.Element {
  const { mode, edit, property } = props;
  const palette = paletteFor(mode);
  const current = edit.styleValue(property);
  const sides = parseBoxSides(current);
  const min = property === "margin" ? -999 : 0;
  const [open, setOpen] = useState(() => boxSidesDiffer(current));
  const all = sides && !boxSidesDiffer(current) ? boxPixels(sides.top) : null;
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>{props.title}</span>
        <span
          style={{
            marginInlineStart: "auto",
            display: "inline-flex",
            gap: 6,
            alignItems: "center"
          }}
        >
          {open ? null : (
            <PixelInput
              label={props.title}
              value={all}
              min={min}
              style={{ ...props.field, width: 64 }}
              onChange={(css) => edit.setStyle(property, css)}
            />
          )}
          <button
            type="button"
            aria-pressed={open}
            aria-label={uiText("design.box.eachSide", { name: props.title })}
            title={uiText("design.box.eachSide", { name: props.title })}
            onClick={() => setOpen((value) => !value)}
            style={{
              display: "inline-flex",
              border: "none",
              background: "transparent",
              padding: 2,
              cursor: "default",
              color: open ? palette.accent : palette.inkMuted
            }}
          >
            <PhosphorGlyph id="rows" size={iconSizes.control} />
          </button>
        </span>
      </div>
      {open ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
          {BOX_SIDES.map((side) => (
            <PixelInput
              key={side}
              label={`${props.title} · ${SIDE_LABEL[side]()}`}
              value={sides ? boxPixels(sides[side]) : null}
              min={min}
              placeholder={SIDE_LABEL[side]()[0] ?? "–"}
              style={{ ...props.field, width: "100%" }}
              onChange={(css) => edit.setStyle(property, withBoxSide(current, side, css))}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The box fields among `controls`, in the order given. */
export function DesignBoxFields(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  field: CSSProperties;
  controls: readonly EditControl[];
}): JSX.Element {
  const { mode, edit, field } = props;
  const palette = paletteFor(mode);
  const label = { ...sizeStyle("caption"), color: palette.inkSecondary };
  const display = edit.styleValue("display");
  const single = (title: string, property: "border-radius" | "gap"): JSX.Element => (
    <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={label}>{title}</span>
      <span style={{ marginInlineStart: "auto" }}>
        <PixelInput
          label={title}
          value={firstBoxPixels(edit.styleValue(property))}
          style={{ ...field, width: 64 }}
          onChange={(css) => edit.setStyle(property, css)}
        />
      </span>
    </label>
  );
  const sides = (property: "padding" | "margin", title: string): JSX.Element => (
    <SidesRow mode={mode} title={title} property={property} edit={edit} field={field} />
  );
  const rows: Partial<Record<EditControl, JSX.Element>> = {
    padding: sides("padding", uiText("design.box.padding")),
    margin: sides("margin", uiText("design.box.margin")),
    radius: single(uiText("design.box.radius"), "border-radius"),
    gap: single(uiText("design.box.gap"), "gap"),
    layout: (
      <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={label}>{uiText("design.box.display")}</span>
        <span style={{ marginInlineStart: "auto" }}>
          <PopupMenuButton
            mode={mode}
            ariaLabel={uiText("design.box.display")}
            variant="plain"
            options={displayChoices(display).map((value) => ({ value, label: value }))}
            value={display || null}
            onSelect={(value) => edit.setStyle("display", value)}
          />
        </span>
      </label>
    )
  };
  return (
    <>
      {props.controls.map((id) => (
        <Fragment key={id}>{rows[id] ?? null}</Fragment>
      ))}
    </>
  );
}
