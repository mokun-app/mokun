/**
 * Design systems in sections: Yours, Style — each one responsive grid, the
 * pack category named on the card (`domain/design-system-groups.ts`). The composer's picker (small cards,
 * "None" first) and the Design systems tab (large cards with specimens) lay
 * the runtime's catalog out the same way.
 */

import type { JSX, ReactNode } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { DesignSystemView } from "../../domain/design-catalog.js";
import { groupDesignSystems } from "../../domain/design-system-groups.js";
import { paletteFor, typeScale, type ThemeMode, weights } from "../../ui/theme/tokens.js";
import { DesignSystemCard } from "./DesignSystemCard.js";
import { useRadioRoving } from "./use-radio-roving.js";

export function DesignSystemSections(props: {
  mode: ThemeMode;
  systems: readonly DesignSystemView[];
  selected: string | null;
  onSelect: (id: string) => void;
  onRemove?: ((id: string) => void) | undefined;
  onRename?: ((id: string, title: string) => Promise<boolean>) | undefined;
  /** Large cards with specimens (the Design systems tab); small cards otherwise. */
  large?: boolean;
  loader?: DesignCatalogPreviewLoader | undefined;
  /** A card before the first section (the picker's "None"). */
  leading?: ReactNode;
  label: string;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const sections = groupDesignSystems(props.systems);
  const roving = useRadioRoving<HTMLDivElement>(false);
  const grid = {
    display: "grid",
    gridTemplateColumns: props.large
      ? "repeat(auto-fill, minmax(220px, 1fr))"
      : "repeat(2, minmax(0, 1fr))",
    gap: props.large ? 12 : 8
  } as const;
  // One section needs no heading: the list is the section.
  const titled = sections.length > 1;
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      // The picker's popover owns its focus; the long tab walks with arrows (focus only).
      {...(props.large ? { ref: roving.ref, onKeyDown: roving.onKeyDown } : {})}
      style={{ display: "grid", gap: 14 }}
    >
      {props.leading ? <div style={grid}>{props.leading}</div> : null}
      {sections.map((section) => (
        <section
          key={section.id}
          aria-label={section.label}
          style={{ display: "grid", gap: 8, contentVisibility: "auto" }}
        >
          {titled ? (
            <h3
              style={{
                margin: 0,
                fontSize: props.large ? typeScale.body : typeScale.label,
                fontWeight: weights.semibold,
                color: palette.ink
              }}
            >
              {section.label}
              <span
                style={{
                  marginInlineStart: 6,
                  fontWeight: weights.regular,
                  color: palette.inkMuted
                }}
              >
                {section.count}
              </span>
            </h3>
          ) : null}
          <div style={grid}>
            {section.systems.map((system) => (
              <DesignSystemCard
                key={system.id}
                mode={mode}
                system={system}
                large={props.large === true}
                showCategory={section.id === "style"}
                loader={props.large ? props.loader : undefined}
                selected={system.id === props.selected}
                onSelect={() => props.onSelect(system.id)}
                {...(system.imported && props.onRemove
                  ? { onRemove: () => props.onRemove?.(system.id) }
                  : {})}
                {...(system.imported && props.onRename
                  ? { onRename: (title: string) => props.onRename!(system.id, title) }
                  : {})}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
