/** What Mokun is doing, or the chip that offers a newer page — the only status that stays in the bar. */

import type { CSSProperties, JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import type { DesignPreviewBarProps } from "./DesignPreviewBar.js";

export function DesignBarStatus(props: {
  mode: ThemeMode;
  bar: Pick<DesignPreviewBarProps, "onViewNewest" | "onCompareNewest" | "working">;
  caption: CSSProperties;
}): JSX.Element {
  const { mode, caption } = props;
  const { onViewNewest, onCompareNewest, working } = props.bar;
  const palette = paletteFor(mode);
  return (
    <span
      role="status"
      style={{ ...caption, display: "inline-flex", gap: 6, alignItems: "center" }}
    >
      {onViewNewest ? (
        <>
          <Button mode={mode} size="compact" variant="secondary" onClick={onViewNewest}>
            {uiText("design.bar.newVersion")}
          </Button>
          {onCompareNewest ? (
            <Button mode={mode} size="compact" variant="secondary" onClick={onCompareNewest}>
              {uiText("design.bar.compare")}
            </Button>
          ) : null}
        </>
      ) : working ? (
        <span title={working} style={{ ...caption, color: palette.inkMuted }}>
          <Spinner size="mini" tone="inherit" gap={6} />
          {working}
        </span>
      ) : null}
    </span>
  );
}
