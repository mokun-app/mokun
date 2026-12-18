/**
 * What an answer still leaves open — todos not finished, checks that did not
 * run — as one card beneath the answer (runtime `openWorkCard`). Swift twin:
 * `OpenWorkCardView`. Panel surface, soft border, a status chip per row:
 * apricot for work in flight, attention for an unchecked part, neutral for
 * the rest. All words arrive localized from the runtime.
 */

import type { JSX } from "react";
import type { OpenWorkCardView } from "../../domain/open-work-card.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Chip, type ChipTone } from "../../ui/primitives/Chip.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  weights,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export function openWorkChipTone(status: string): ChipTone {
  switch (status) {
    case "in_progress":
      return "accent";
    case "unverified":
      return "warning";
    case "completed":
      return "success";
    default:
      return "neutral";
  }
}

export function OpenWorkCard({
  mode,
  card
}: {
  mode: ThemeMode;
  card: OpenWorkCardView;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      data-open-work=""
      aria-label={card.heading}
      style={{
        margin: "8px 0 0",
        padding: 10,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        borderRadius: radii.card,
        background: withAlpha(palette.panelBackground, 0.92),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          color: palette.inkSecondary,
          ...sizeStyle("caption"),
          fontWeight: weights.medium
        }}
      >
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
          <PhosphorGlyph id="list-checks" size={iconSizes.inline} />
        </span>
        {card.heading}
      </div>
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 6 }}>
        {card.items.map((item, index) => (
          <li
            key={`${index}:${item.text}`}
            style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}
          >
            <Chip mode={mode} size="compact" tone={openWorkChipTone(item.status)}>
              {item.statusLabel}
            </Chip>
            <span
              style={{
                minWidth: 0,
                overflowWrap: "anywhere",
                color: palette.ink,
                ...sizeStyle("bodySmall")
              }}
            >
              {item.text}
            </span>
          </li>
        ))}
      </ul>
      {card.more ? (
        <div style={{ color: palette.inkMuted, ...sizeStyle("caption") }}>{card.more}</div>
      ) : null}
    </section>
  );
}
