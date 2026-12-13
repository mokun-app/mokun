/**
 * "Styles changed" on a page, and beside it "Update pages" when the page can be
 * restyled (the Design preview bar and the Canvas header share it). The pill
 * only reports; the action asks the page's chat to rebuild the pages against
 * the changed styles.
 */

import type { JSX } from "react";
import type { DriftBadgeView } from "../../domain/design-drift.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

export function DriftMark(props: { mode: ThemeMode; view: DriftBadgeView }): JSX.Element {
  const { mode, view } = props;
  const { update } = view;
  return (
    <>
      <Badge mode={mode} tone="warning" title={view.title}>
        {view.text}
      </Badge>
      {update ? (
        <ToolbarButton
          mode={mode}
          label={update.label}
          glyph="arrows-clockwise"
          text={update.label}
          disabled={update.disabled}
          onClick={update.onClick}
        />
      ) : null}
    </>
  );
}
