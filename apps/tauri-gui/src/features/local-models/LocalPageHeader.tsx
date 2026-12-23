/** The head of a page behind Mokun's list of models: the way back and the page's name. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, paletteFor, roleStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { LOCAL_ENGINE_NAME } from "./local-model-actions.js";

export function LocalPageHeader({
  mode,
  title,
  onBack
}: {
  mode: ThemeMode;
  /** Null while it is being read. */
  title: string | null;
  onBack: () => void;
}): JSX.Element {
  return (
    <header style={{ display: "flex", flexDirection: "column", alignItems: "start", gap: 12 }}>
      <Button
        mode={mode}
        size="compact"
        title={uiText("localModels.customize.back")}
        onClick={onBack}
      >
        <PhosphorGlyph id="caret-left" size={iconSizes.caption} />
        {LOCAL_ENGINE_NAME}
      </Button>
      {title ? (
        <h2 style={{ margin: 0, ...roleStyle("heading"), color: paletteFor(mode).ink }}>{title}</h2>
      ) : null}
    </header>
  );
}
