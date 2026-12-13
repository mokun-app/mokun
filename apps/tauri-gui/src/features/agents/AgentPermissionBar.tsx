/**
 * The bar that sticks to the bottom while the draft's rules differ from the
 * saved agent's: how many were added, removed and changed, and Revert. Save
 * stays the agent editor's own button.
 */

import type { JSX } from "react";
import type { GrantDiffCounts } from "../../domain/agent-grant-diff.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { elevation, paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";

const KINDS = ["added", "removed", "changed"] as const;

/** "2 added · 1 removed"; kinds with no rule are left out. Null when nothing differs. */
export function dirtyParts(counts: GrantDiffCounts): string | null {
  const parts = KINDS.filter((kind) => counts[kind] > 0).map((kind) =>
    uiText(`agents.permissions.dirty.${kind}`, { count: counts[kind] })
  );
  return parts.length === 0 ? null : parts.join(" · ");
}

export function UnsavedBar({
  mode,
  counts,
  disabled,
  onRevert
}: {
  mode: ThemeMode;
  counts: GrantDiffCounts;
  disabled: boolean;
  onRevert: () => void;
}): JSX.Element | null {
  const parts = dirtyParts(counts);
  if (parts === null) return null;
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      style={{
        position: "sticky",
        bottom: 16,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "8px 8px 8px 16px",
        borderRadius: radii.card,
        background: palette.chromeRaised,
        boxShadow: `${elevation("float")}, inset 0 0 0 1px ${palette.borderSoft}`,
        ...sizeStyle("bodySmall"),
        color: palette.ink
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        {uiText("agents.permissions.dirty.line", { parts })}
      </span>
      <Button mode={mode} size="compact" variant="secondary" disabled={disabled} onClick={onRevert}>
        {uiText("agents.permissions.revert")}
      </Button>
    </div>
  );
}
