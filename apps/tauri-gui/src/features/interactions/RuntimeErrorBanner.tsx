/**
 * Runtime error banner: latest backend failure with dismissal. Point-in-time
 * delivery — dismissal drops it locally; a repeat failure re-raises.
 * Look: the inset danger `NoticeCard` with an × dismiss.
 */

import type { JSX } from "react";
import type { RuntimeErrorView } from "../../application/chat-store-view.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { NoticeCard } from "./NoticeCard.js";
import { uiText } from "../../i18n/ui-text.js";
import { weights } from "../../ui/theme/tokens.js";

export interface RuntimeErrorBannerProps {
  mode: ThemeMode;
  error: RuntimeErrorView | null;
  onDismiss: () => void;
}

export function RuntimeErrorBanner({
  mode,
  error,
  onDismiss
}: RuntimeErrorBannerProps): JSX.Element | null {
  if (!error) return null;
  return (
    <NoticeCard
      mode={mode}
      tone="danger"
      role="alert"
      onDismiss={onDismiss}
      dismissLabel={uiText("interactions.dismissError")}
    >
      <strong style={{ fontWeight: weights.semibold }}>{error.category}: </strong>
      {error.message}
    </NoticeCard>
  );
}
