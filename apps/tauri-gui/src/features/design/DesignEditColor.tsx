/**
 * The edit view's "Farbe" section (Swift `DesignEditControls`): which colour
 * (text or background) is being set, the swatches of the page's own colour
 * tokens, "Custom…" for any other colour, and whether a token colour changes
 * only this element or the token itself.
 */

import { useState, type JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { colorInputValue, isTransparentColor } from "../../domain/design-edit.js";
import { foldSwatches, swatchesPerRow } from "../../domain/design-swatch-fold.js";
import { tokenLabel, tokenReference, tokenValueRef } from "../../domain/design-edit-view.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { FoldCell, SWATCH_GAP, SWATCH_SIZE, Swatch, swatchGrid } from "./DesignSwatches.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { PanelSection, PanelSectionHeader } from "../../ui/primitives/PanelList.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";

type ColorTarget = "color" | "background-color";
type ColorScope = "here" | "everywhere";

/** "Custom…": the system colour picker behind a tile of the swatches' size. */
function CustomColor(props: {
  mode: ThemeMode;
  value: string;
  faded: boolean;
  onChange: (hex: string) => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <label
      title={uiText("design.edit.colorOwn")}
      style={{
        position: "relative",
        width: SWATCH_SIZE,
        height: SWATCH_SIZE,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.tile,
        border: `1px dashed ${palette.inkMuted}`,
        color: palette.inkMuted,
        // The picker cannot show "no colour"; a faded tile says the element has none.
        opacity: props.faded ? opacity.dimmed : 1
      }}
    >
      <PhosphorGlyph id="plus" size={iconSizes.caption} />
      <input
        type="color"
        aria-label={uiText("design.edit.colorOwn")}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          opacity: 0,
          cursor: "default"
        }}
      />
    </label>
  );
}

export function DesignEditColor(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  /** An element with text sets its text or its background colour; any other one only its background. */
  withText: boolean;
}): JSX.Element {
  const { mode, edit } = props;
  const palette = paletteFor(mode);
  const [chosen, setChosen] = useState<ColorTarget>(props.withText ? "color" : "background-color");
  const [scope, setScope] = useState<ColorScope>("here");
  const [showsAll, setShowsAll] = useState(false);
  const [gridRef, gridWidth] = useElementWidth<HTMLDivElement>();
  const property: ColorTarget = props.withText ? chosen : "background-color";
  const current = edit.styleValue(property);
  const reference = tokenReference(current);
  const colors = edit.tokens.filter((token) => token.kind === "color");
  const token = reference ? colors.find((entry) => entry.name === reference) : undefined;
  const everywhere = scope === "everywhere" && token !== undefined;
  const shown = token ? edit.tokenValue(token) : current;
  const fold = foldSwatches(
    colors.length,
    gridWidth === null ? colors.length : swatchesPerRow(gridWidth, SWATCH_SIZE, SWATCH_GAP),
    showsAll
  );
  const caption = { ...sizeStyle("caption"), color: palette.inkSecondary };
  return (
    <PanelSection label={uiText("design.edit.sectionColor")}>
      <PanelSectionHeader mode={mode} title={uiText("design.edit.sectionColor")} />
      {props.withText ? (
        <SegmentedControl
          mode={mode}
          label={uiText("design.edit.colorTarget")}
          segments={[
            {
              value: "color",
              label: uiText("design.edit.text"),
              title: uiText("design.edit.text")
            },
            {
              value: "background-color",
              label: uiText("design.edit.background"),
              title: uiText("design.edit.background")
            }
          ]}
          value={property}
          onChange={setChosen}
        />
      ) : null}
      <span style={caption}>{uiText("design.edit.colorFromPage")}</span>
      <div
        ref={gridRef}
        role="radiogroup"
        aria-label={uiText("design.edit.colorFromPage")}
        style={swatchGrid}
      >
        {colors.slice(0, fold.visible).map((entry) => (
          <Swatch
            key={entry.name}
            mode={mode}
            title={tokenLabel(entry.name)}
            color={edit.tokenValue(entry)}
            selected={entry.name === reference}
            onClick={() => edit.setStyle(property, tokenValueRef(entry.name))}
          />
        ))}
        {fold.folds ? (
          <FoldCell
            mode={mode}
            hidden={fold.hidden}
            expanded={showsAll}
            title={
              showsAll
                ? uiText("design.edit.showFewerColors")
                : uiText("design.edit.showAllColors", { count: colors.length })
            }
            onClick={() => setShowsAll(!showsAll)}
          />
        ) : null}
      </div>
      <div>
        <CustomColor
          mode={mode}
          value={colorInputValue(shown)}
          faded={!token && isTransparentColor(current)}
          onChange={(hex) =>
            everywhere && token ? edit.setToken(token.name, hex) : edit.setStyle(property, hex)
          }
        />
      </div>
      <SegmentedControl
        mode={mode}
        label={uiText("design.edit.scopeLabel")}
        segments={[
          {
            value: "here",
            label: uiText("design.edit.scopeHere"),
            title: uiText("design.edit.scopeHere")
          },
          {
            value: "everywhere",
            label: uiText("design.edit.scopeEverywhere"),
            title: uiText("design.edit.scopeEverywhere"),
            disabled: token === undefined
          }
        ]}
        value={everywhere ? "everywhere" : "here"}
        onChange={setScope}
      />
      {everywhere && token ? (
        <span style={{ ...caption, color: palette.inkMuted }}>
          {uiText("design.edit.scopeHint", { token: tokenLabel(token.name) })}
        </span>
      ) : null}
    </PanelSection>
  );
}
