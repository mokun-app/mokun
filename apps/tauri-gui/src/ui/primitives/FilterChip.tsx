/**
 * A chip that narrows a list to one kind (Swift `MokunFilterChip`): a glyph, the kind's name and its count.
 * One of a radio group; the selected chip carries a ✕, and pressing it shows everything again.
 */

import type { JSX, ReactNode } from "react";
import { formatLocale } from "../../domain/ui-locale.js";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { iconSizes, type ThemeMode } from "../theme/tokens.js";
import { Chip } from "./Chip.js";

export interface FilterChipProps {
  mode: ThemeMode;
  glyph: ReactNode;
  title: string;
  count: number;
  selected: boolean;
  /** What pressing the selected chip does, in words. */
  clearLabel: string;
  /** Selects this kind, or `false` to show everything again. */
  onSelect: (selected: boolean) => void;
}

export function FilterChip(props: FilterChipProps): JSX.Element {
  const { mode, selected } = props;
  return (
    <Chip
      mode={mode}
      radio
      selected={selected}
      {...(selected ? { title: props.clearLabel } : {})}
      onClick={() => props.onSelect(!selected)}
    >
      <span aria-hidden="true" style={{ display: "inline-flex" }}>
        {props.glyph}
      </span>
      {`${props.title} ${props.count.toLocaleString(formatLocale)}`}
      {selected ? (
        <span aria-hidden="true" style={{ display: "inline-flex" }}>
          <PhosphorGlyph id="x" size={iconSizes.chevron} />
        </span>
      ) : null}
    </Chip>
  );
}
