/** Before the first listing: the failure with a retry, or a quiet loading line. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

export function LibraryNotLoaded({
  mode,
  error,
  loading,
  onRetry
}: {
  mode: ThemeMode;
  error: string | null;
  loading: boolean;
  onRetry: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return error !== null && !loading ? (
    <EmptyState
      mode={mode}
      role="alert"
      glyph="warning"
      title={uiText("library.loadFailed")}
      text={error}
      action={
        <Button mode={mode} size="compact" onClick={onRetry}>
          {uiText("library.retry")}
        </Button>
      }
    />
  ) : (
    <span role="status" style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
      {uiText("library.loading")}
    </span>
  );
}
