/**
 * The `provenance` chip of the Design preview and Canvas bars: where the shown
 * page was copied from ("From your chat “Pitch Q4”"), that the other side has a
 * newer version ("Newer version in “Pitch Q4” · View") or changed ("Changed in
 * Design · View"). A click leads to the other side; a source that is no longer
 * reachable says so and is no button. A copy also offers "Disconnect" in a
 * small menu beside the chip; a "Newer version" chip opens the take-over
 * sheet, so that menu also leads to the source.
 */

import type { JSX } from "react";
import type { ProvenanceRoute, ProvenanceView } from "../../domain/artifact-provenance.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";

/** What a bar hands its chip: the words, the way to the other side when there is one, and the way to cut the link. */
export interface ProvenanceChipProps {
  view: ProvenanceView;
  onOpen: (route: ProvenanceRoute) => void;
  /** Present on a copy: removes its link to the source. */
  onDisconnect?: (() => void) | undefined;
  /** Present on a "Newer version" chip, whose click takes the version over: the way to the source itself. */
  onShowSource?: (() => void) | undefined;
}

/**
 * The visible words stop here; the tooltip and accessible name keep them whole.
 * @provenance design
 */
const CHIP_CHARS = 34;

function clip(text: string): string {
  const chars = [...text];
  return chars.length > CHIP_CHARS ? `${chars.slice(0, CHIP_CHARS - 1).join("")}…` : text;
}

const GLYPHS = {
  from: "copy",
  newer: "arrow-square-out",
  changed: "arrows-clockwise",
  gone: "copy"
} as const;

export function ProvenanceChip(props: ProvenanceChipProps & { mode: ThemeMode }): JSX.Element {
  const { mode, view, onDisconnect, onShowSource } = props;
  const { route } = view;
  const chip = route ? (
    <ToolbarButton
      mode={mode}
      label={view.text}
      glyph={GLYPHS[view.state]}
      text={clip(view.text)}
      style={{ flexShrink: 1 }}
      onClick={() => props.onOpen(route)}
    />
  ) : (
    <Badge mode={mode} title={view.text}>
      {clip(view.text)}
    </Badge>
  );
  if (!onDisconnect && !onShowSource) return chip;
  const options = [
    ...(onShowSource ? [{ value: "source", label: uiText("designTakeOver.showOriginal") }] : []),
    ...(onDisconnect
      ? [{ value: "disconnect", label: uiText("designFolders.provenance.disconnect") }]
      : [])
  ];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 0, minWidth: 0 }}>
      {chip}
      <PopupMenuButton
        mode={mode}
        variant="plain"
        align="end"
        ariaLabel={uiText("designFolders.provenance.options")}
        title={uiText("designFolders.provenance.options")}
        options={options}
        value={null}
        onSelect={(value) => (value === "source" ? onShowSource?.() : onDisconnect?.())}
        trigger={<PhosphorGlyph id="caret-down" size={iconSizes.chevron} />}
      />
    </span>
  );
}
