/**
 * The grips on the left of the selection bar, by the kind of the picked element: a text gets its
 * size, Bold, color and alignment; an image its Replace, fit and alt text (`DesignImageGrips`); any
 * other element its background color, corner radius and padding. Each is one compact control; the ones that need room open a popover over the page.
 * Changes apply on their own (`app/use-design-edit.ts`).
 */

import type { JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import type { DesignImageControls } from "../../app/use-design-image-controls.js";
import { isTransparentColor } from "../../domain/design-edit.js";
import { tokenReference, type DesignElementKind } from "../../domain/design-edit-view.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { iconSizes, paletteFor, radii, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { GripPopover, type PopoverSide } from "./DesignGripPopover.js";
import { DesignBoldToggle } from "./DesignBoldToggle.js";
import { DesignBoxFields, designFieldStyle } from "./DesignBoxFields.js";
import { DesignEditColor } from "./DesignEditColor.js";
import { DesignImageGrips } from "./DesignImageGrips.js";
import { DesignSizeStepper } from "./DesignSizeStepper.js";

/**
 * Edge of the round color swatch on the bar.
 * @provenance design
 */
const SWATCH_EDGE = 18;

/** The color a style value shows: a page token resolves to its value, anything else is itself. */
function shownColor(edit: DesignEdit, property: string): string {
  const value = edit.styleValue(property);
  const reference = tokenReference(value);
  const token = reference ? edit.tokens.find((entry) => entry.name === reference) : undefined;
  return token ? edit.tokenValue(token) : value;
}

function ColorButton(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  text: boolean;
  side: PopoverSide;
}): JSX.Element {
  const { mode, edit } = props;
  const palette = paletteFor(mode);
  const color = shownColor(edit, props.text ? "color" : "background-color");
  const none = color === "" || isTransparentColor(color);
  const label = uiText("design.edit.sectionColor");
  return (
    <GripPopover
      mode={mode}
      side={props.side}
      label={label}
      trigger={(open, toggle) => (
        <button
          type="button"
          aria-label={label}
          title={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-popover-trigger=""
          onClick={toggle}
          className="cx-chrome-btn"
          style={{
            width: tileSizes.sm,
            height: tileSizes.sm,
            padding: 0,
            border: "none",
            background: "transparent",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "default",
            borderRadius: radii.toolbarButton
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: SWATCH_EDGE,
              height: SWATCH_EDGE,
              borderRadius: radii.pill,
              boxSizing: "border-box",
              background: none ? "transparent" : color,
              border: `1.5px ${none ? "dashed" : "solid"} ${palette.inkMuted}`
            }}
          />
        </button>
      )}
    >
      <DesignEditColor mode={mode} edit={edit} withText={props.text} />
    </GripPopover>
  );
}

const ALIGNMENT_GLYPH = {
  left: "text-align-left",
  center: "text-align-center",
  right: "text-align-right"
} as const;

function AlignmentMenu(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element {
  const { mode, edit } = props;
  const current = edit.styleValue("text-align");
  const known = (Object.keys(ALIGNMENT_GLYPH) as Array<keyof typeof ALIGNMENT_GLYPH>).find(
    (key) => key === current
  );
  return (
    <PopupMenuButton
      mode={mode}
      variant="plain"
      ariaLabel={uiText("design.edit.alignment")}
      title={uiText("design.edit.alignment")}
      value={known ?? null}
      onSelect={(value) => edit.setStyle("text-align", value)}
      options={[
        { value: "left", label: uiText("design.edit.alignLeft"), glyph: ALIGNMENT_GLYPH.left },
        {
          value: "center",
          label: uiText("design.edit.centerTitle"),
          glyph: ALIGNMENT_GLYPH.center
        },
        { value: "right", label: uiText("design.edit.alignRight"), glyph: ALIGNMENT_GLYPH.right }
      ]}
      trigger={<PhosphorGlyph id={ALIGNMENT_GLYPH[known ?? "left"]} size={iconSizes.toolbar} />}
      className="cx-chrome-btn"
      style={{
        width: tileSizes.sm,
        height: tileSizes.sm,
        justifyContent: "center",
        border: "none"
      }}
    />
  );
}

/** One box control (corner radius, padding) as a button with its field in a popover. */
function BoxFieldButton(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  side: PopoverSide;
  control: "radius" | "padding";
  glyph: string;
  label: string;
}): JSX.Element {
  const { mode } = props;
  return (
    <GripPopover
      mode={mode}
      side={props.side}
      label={props.label}
      trigger={(open, toggle) => (
        <ToolbarButton
          mode={mode}
          size={tileSizes.sm}
          glyph={props.glyph}
          label={props.label}
          pressed={open}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-popover-trigger=""
          onClick={toggle}
        />
      )}
    >
      <DesignBoxFields
        mode={mode}
        edit={props.edit}
        field={designFieldStyle(mode)}
        controls={[props.control]}
      />
    </GripPopover>
  );
}

/** The grips of one element kind. */
export function DesignSelectGrips(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  kind: DesignElementKind;
  side: PopoverSide;
  image?: DesignImageControls | undefined;
}): JSX.Element {
  const { mode, edit, side } = props;
  if (props.kind === "image") {
    return <DesignImageGrips mode={mode} edit={edit} image={props.image} side={side} />;
  }
  if (props.kind === "text") {
    return (
      <>
        <DesignSizeStepper mode={mode} edit={edit} />
        <DesignBoldToggle mode={mode} edit={edit} />
        <ColorButton mode={mode} edit={edit} text side={side} />
        <AlignmentMenu mode={mode} edit={edit} />
      </>
    );
  }
  return (
    <>
      <ColorButton mode={mode} edit={edit} text={false} side={side} />
      <BoxFieldButton
        mode={mode}
        edit={edit}
        side={side}
        control="radius"
        glyph="grid-corners"
        label={uiText("design.box.radius")}
      />
      <BoxFieldButton
        mode={mode}
        edit={edit}
        side={side}
        control="padding"
        glyph="rows"
        label={uiText("design.box.padding")}
      />
    </>
  );
}
