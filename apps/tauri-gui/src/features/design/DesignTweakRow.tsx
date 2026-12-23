/**
 * One control a design page declares for itself (Tweaks in Fine-tune): the
 * label the page gave it (already in the user's language) over the control
 * its kind asks for — a slider with its value and unit, a segmented choice
 * (a menu for many options), a switch or a color well. Changes go through
 * `DesignEdit.setTweak`, previewed live and written on Save.
 */

import type { JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { colorInputValue } from "../../domain/design-edit.js";
import {
  formatTweakNumber,
  tweakControl,
  type DesignTweakControl,
  type DesignTweakView
} from "../../domain/design-tweaks.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { Slider } from "../../ui/primitives/Slider.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { paletteFor, type ThemeMode, sizeStyle, weights } from "../../ui/theme/tokens.js";

function ControlBody(props: {
  mode: ThemeMode;
  tweak: DesignTweakView;
  control: DesignTweakControl;
  edit: DesignEdit;
}): JSX.Element {
  const { mode, tweak, control, edit } = props;
  switch (control.control) {
    case "slider":
      return (
        <Slider
          mode={mode}
          aria-label={tweak.label}
          min={control.min}
          max={control.max}
          step={control.step}
          value={control.value}
          onChange={(event) => edit.setTweak(tweak.id, Number(event.target.value))}
        />
      );
    case "choice":
      return control.segmented ? (
        <SegmentedControl
          mode={mode}
          label={tweak.label}
          segments={control.options.map((option) => ({
            value: option.value,
            label: option.label,
            title: option.label
          }))}
          value={control.value ?? ""}
          onChange={(value) => edit.setTweak(tweak.id, value)}
        />
      ) : (
        <PopupMenuButton
          mode={mode}
          ariaLabel={tweak.label}
          options={control.options.map((option) => ({ value: option.value, label: option.label }))}
          value={control.value}
          onSelect={(value) => edit.setTweak(tweak.id, value)}
        />
      );
    case "switch":
      return (
        <Switch
          mode={mode}
          size="small"
          label={tweak.label}
          checked={control.checked}
          onToggle={() => edit.setTweak(tweak.id, !control.checked)}
        />
      );
    case "color":
      return (
        <input
          type="color"
          aria-label={tweak.label}
          value={colorInputValue(control.value)}
          onChange={(event) => edit.setTweak(tweak.id, event.target.value)}
        />
      );
  }
}

/** What stands beside the label: a range's number with its unit, a color's text. */
function shownValue(control: DesignTweakControl): string {
  if (control.control === "slider") return formatTweakNumber(control.value, control.unit);
  if (control.control === "color") return control.value;
  return "";
}

export function DesignTweakRow(props: {
  mode: ThemeMode;
  tweak: DesignTweakView;
  edit: DesignEdit;
}): JSX.Element {
  const { mode, tweak, edit } = props;
  const palette = paletteFor(mode);
  const control = tweakControl(tweak, edit.tweakDraft(tweak.id));
  // A switch reads best on the label's line; the others take the line below.
  const inline = control.control === "switch";
  const value = shownValue(control);
  return (
    <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <span
          title={tweak.label}
          style={{
            flex: 1,
            minWidth: 0,
            ...sizeStyle("caption"),
            fontWeight:
              edit.tweakDraft(tweak.id) !== undefined ? weights.semibold : weights.regular,
            color: palette.inkSecondary,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {tweak.label}
        </span>
        {value ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{value}</span>
        ) : null}
        {inline ? <ControlBody mode={mode} tweak={tweak} control={control} edit={edit} /> : null}
      </div>
      {inline ? null : <ControlBody mode={mode} tweak={tweak} control={control} edit={edit} />}
    </div>
  );
}
