/**
 * The page's declared tweaks ("Controls") and every design token of the page ("All colors and
 * sizes"), previewed live and written into the page after a quiet moment (one flush, one undo
 * step). State lives in `use-design-edit.ts` (`startTweaks`); the page view that lays them out is
 * `DesignPageContent.tsx`, a selected element's fields are `DesignEditView.tsx`.
 */

import type { JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { colorInputValue, designTokenNumber } from "../../domain/design-edit.js";
import { PanelSection, PanelSectionHeader } from "../../ui/primitives/PanelList.js";
import { Slider } from "../../ui/primitives/Slider.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { DesignTweakRow } from "./DesignTweakRow.js";
import { paletteFor, type ThemeMode, sizeStyle, weights } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

/** The page's own tweaks, each previewed on its own; nothing when the page declares none. */
export function DesignControlsSection(props: {
  mode: ThemeMode;
  edit: DesignEdit;
}): JSX.Element | null {
  const { mode, edit } = props;
  if (edit.tweaks.length === 0) return null;
  return (
    <PanelSection label={uiAction("design.controls").label}>
      <PanelSectionHeader mode={mode} title={uiAction("design.controls").label} />
      <div style={{ display: "grid", gap: 12 }}>
        {edit.tweaks.map((tweak) => (
          <DesignTweakRow key={tweak.id} mode={mode} tweak={tweak} edit={edit} />
        ))}
      </div>
    </PanelSection>
  );
}

/** Every token of the page that no tweak drives, with a field for each; its loading and empty state. */
export function DesignTokenList(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element {
  const { mode, edit } = props;
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {edit.tokensLoading ? (
        <span role="status" style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("design.edit.loadingTokens")}
        </span>
      ) : null}
      {!edit.tokensLoading && !edit.error && edit.tokens.length === 0 ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("design.edit.noTokens")}
        </span>
      ) : null}
      <TokenRows mode={mode} edit={edit} />
    </div>
  );
}

function TokenRows(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element {
  const { mode, edit } = props;
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {edit.tokens.map((token) => {
        const value = edit.tokenValue(token);
        const number = designTokenNumber(value);
        return (
          <label
            key={token.name}
            style={{
              display: "grid",
              gridTemplateColumns: "120px 1fr auto",
              alignItems: "center",
              gap: 8
            }}
          >
            <span
              title={token.name}
              style={{
                ...sizeStyle("caption"),
                fontWeight: token.edited ? weights.semibold : weights.regular,
                color: palette.inkSecondary,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {token.name}
            </span>
            {token.kind === "color" ? (
              <input
                type="color"
                aria-label={token.name}
                value={colorInputValue(value)}
                onChange={(event) => edit.setToken(token.name, event.target.value)}
              />
            ) : token.kind === "text" ? (
              <TextField
                mode={mode}
                size="compact"
                aria-label={token.name}
                value={value}
                onChange={(event) => edit.setToken(token.name, event.target.value)}
              />
            ) : (
              <Slider
                mode={mode}
                aria-label={token.name}
                min={0}
                max={number.max}
                step={number.max / 100}
                value={number.number}
                onChange={(event) =>
                  edit.setToken(token.name, number.with(Number(event.target.value)))
                }
              />
            )}
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{value}</span>
          </label>
        );
      })}
    </div>
  );
}
