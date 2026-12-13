/**
 * The engine is not connected: providers are stored by it, so the pane waits.
 * The page retries on its own; "Try now" does not wait for the next try.
 */

import type { JSX } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function ProviderOffline({
  mode,
  onRetry
}: {
  mode: ThemeMode;
  onRetry: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <EmptyState
      mode={mode}
      glyph="plug"
      title={uiText("providerPane.offline.title")}
      text={uiText("providerPane.offline.body")}
      action={
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span
            role="status"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              ...sizeStyle("body"),
              color: palette.inkSecondary
            }}
          >
            <Spinner size="small" tone="inherit" />
            {uiText("providerPane.offline.reconnecting")}
          </span>
          <Button mode={mode} size="compact" onClick={onRetry}>
            {uiText("providerPane.offline.tryNow")}
          </Button>
        </div>
      }
    />
  );
}
