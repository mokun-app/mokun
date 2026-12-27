/**
 * The bar that sticks to the bottom while the draft's rules differ from the
 * saved agent's: how many were added, removed and changed, and Revert. Save
 * stays the agent editor's own button.
 */

import type { JSX } from "react";
import type { diffCounts } from "../../domain/agent-grant-sections.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { ChangeBar } from "../../ui/primitives/ChangeBar.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

const KINDS = ["added", "removed", "changed"] as const;

/** "2 added · 1 removed"; kinds with no rule are left out. Null when nothing differs. */
export function dirtyParts(counts: ReturnType<typeof diffCounts>): string | null {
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
  counts: ReturnType<typeof diffCounts>;
  disabled: boolean;
  onRevert: () => void;
}): JSX.Element | null {
  const parts = dirtyParts(counts);
  if (parts === null) return null;
  return (
    <ChangeBar mode={mode} text={uiText("agents.permissions.dirty.line", { parts })}>
      <Button mode={mode} size="compact" variant="secondary" disabled={disabled} onClick={onRevert}>
        {uiText("agents.permissions.revert")}
      </Button>
    </ChangeBar>
  );
}
