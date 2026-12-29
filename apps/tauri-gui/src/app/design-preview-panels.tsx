/**
 * The Design preview's panels, composed from their hooks (kept out of `use-design-tab.tsx`): the
 * comments panel (the page panel's Comments tab, the Canvas's card) and the History banner while
 * an earlier version is on screen.
 */

import type { JSX } from "react";
import { DesignCommentsPanel } from "../features/design/DesignCommentsPanel.js";
import { DesignHistoryBanner } from "../features/design/DesignHistoryBanner.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { DesignComments } from "./use-design-comments.js";
import type { DesignVersions } from "./use-design-versions.js";
import { formatLocale } from "../domain/ui-locale.js";

export const formatDesignTime = (epochMs: number): string =>
  new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(epochMs)
  );

/**
 * The comments panel; `working`: a chat run is in flight. `embedded` fills the page panel's tab;
 * otherwise `onClose` ends comment mode in the Canvas's card.
 */
export function designCommentsPanel(
  mode: ThemeMode,
  comments: DesignComments,
  options: { working: boolean; onClose?: () => void; embedded?: boolean }
): JSX.Element {
  return (
    <DesignCommentsPanel
      mode={mode}
      working={options.working}
      queued={comments.queued}
      embedded={options.embedded}
      onClose={options.onClose}
      pins={comments.pins.pins}
      detached={comments.detached}
      onDismissError={comments.dismissError}
      canSend={comments.pins.send !== null}
      sending={comments.sending}
      onResolve={comments.resolve}
      onReopen={comments.reopen}
      error={comments.error}
      onRemove={comments.remove}
      onSend={() => void comments.send()}
      onSendPin={(id) => void comments.sendPin(id)}
    />
  );
}

/** "Viewing an earlier version · Restore · Back to current" while one is shown. */
export function designHistoryBanner(mode: ThemeMode, versions: DesignVersions): JSX.Element | null {
  const version = versions.shownVersion;
  if (!version) return null;
  return (
    <DesignHistoryBanner
      mode={mode}
      label={version.label}
      when={formatDesignTime(version.startedAt)}
      onRestore={() => void versions.restore(version)}
      restoring={versions.restoring}
      onBack={versions.showCurrent}
    />
  );
}
