/**
 * The page panel's "Look" section: the page's colour tokens as a row of swatches (each opens the
 * system colour editor for that token; past two rows the rest folds behind "+N") and, behind a
 * collapsible section, the full list of colours and sizes. State lives in `use-design-edit.ts`.
 */

import { useState, type JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import { foldSwatches, swatchesPerRow } from "../../domain/design-swatch-fold.js";
import { tokenLabel } from "../../domain/design-edit-view.js";
import { uiText } from "../../i18n/ui-text.js";
import { PanelSection, PanelSectionHeader } from "../../ui/primitives/PanelList.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import { FoldCell, SWATCH_GAP, SWATCH_SIZE, TokenSwatch, swatchGrid } from "./DesignSwatches.js";
import { DesignTokenList } from "./DesignTokenSection.js";

function PageSwatches(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element | null {
  const { mode, edit } = props;
  const [showsAll, setShowsAll] = useState(false);
  const [gridRef, gridWidth] = useElementWidth<HTMLDivElement>();
  const colors = edit.tokens.filter((token) => token.kind === "color");
  const fold = foldSwatches(
    colors.length,
    gridWidth === null ? colors.length : swatchesPerRow(gridWidth, SWATCH_SIZE, SWATCH_GAP),
    showsAll
  );
  if (colors.length === 0) return null;
  return (
    <div ref={gridRef} style={swatchGrid}>
      {colors.slice(0, fold.visible).map((token) => (
        <TokenSwatch
          key={token.name}
          mode={mode}
          title={tokenLabel(token.name)}
          value={edit.tokenValue(token)}
          onChange={(hex) => edit.setToken(token.name, hex)}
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
  );
}

/** The page's colour tokens as swatches; absent while the page has none. */
export function DesignPageLook(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element {
  const { mode, edit } = props;
  return (
    <PanelSection label={uiText("design.pagePanel.look")}>
      <PanelSectionHeader mode={mode} title={uiText("design.pagePanel.look")} />
      <PageSwatches mode={mode} edit={edit} />
    </PanelSection>
  );
}

/** Every colour and size of the page behind a closed header that counts them. */
export function DesignPageTokens(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element {
  const { mode, edit } = props;
  const [open, setOpen] = useState(false);
  return (
    <PanelSection label={uiText("design.pagePanel.allTokens")}>
      <PanelSectionHeader
        mode={mode}
        title={uiText("design.pagePanel.allTokens")}
        count={String(edit.tokens.length)}
        open={open}
        onToggle={() => setOpen(!open)}
      />
      {open ? <DesignTokenList mode={mode} edit={edit} /> : null}
    </PanelSection>
  );
}
