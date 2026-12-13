/**
 * The provider-grouped model catalog list: the model section of the composer's
 * Model & thinking popover and the sub-agent model picker in Customize.
 */

import type { JSX } from "react";
import { useEffect, useMemo, useRef } from "react";
import { groupModelOptions, type ProviderModelOption } from "../providers/model-catalog.js";
import { modelRowText } from "./model-row-text.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { ComposerPickerEmpty, ComposerPickerRow } from "./ComposerPickerRow.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ComposerModelsListProps {
  mode: ThemeMode;
  options: ReadonlyArray<ProviderModelOption>;
  isSelected: (option: ProviderModelOption) => boolean;
  onSelect: (option: ProviderModelOption) => void;
  /** Group header for a provider id (Swift `providerName`); defaults to the id. */
  providerLabel?: ((providerId: string) => string) | undefined;
}

export function ComposerModelsList({
  mode,
  options,
  isSelected,
  onSelect,
  providerLabel
}: ComposerModelsListProps): JSX.Element {
  const palette = paletteFor(mode);
  const groups = useMemo(() => groupModelOptions(options), [options]);
  const scroller = useRef<HTMLDivElement>(null);
  // The list opens scrolled to the current selection (Swift `scrollTo(anchor: .center)`).
  useEffect(() => {
    const own = scroller.current?.querySelector('[aria-selected="true"]');
    if (own instanceof HTMLElement) {
      own.scrollIntoView?.({ block: "center" });
    }
  }, []);
  if (groups.length === 0) {
    return <ComposerPickerEmpty mode={mode} message={uiText("chat.pickers.noModels")} />;
  }
  return (
    <div
      ref={scroller}
      style={{
        maxHeight: 280,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 8
      }}
    >
      {groups.map(([provider, entries]) => (
        <div key={provider} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {provider ? (
            <div
              style={{
                padding: "0 8px",
                ...sizeStyle("caption", "semibold"),
                color: palette.inkMuted
              }}
            >
              {providerLabel ? providerLabel(provider) : (entries[0]?.providerLabel ?? provider)}
            </div>
          ) : null}
          {entries.map((option) => {
            const text = modelRowText(option);
            return (
              <ComposerPickerRow
                key={`${option.provider}:${option.model}`}
                mode={mode}
                role="option"
                selected={isSelected(option)}
                glyph="cpu"
                title={text.title}
                idLine={text.idLine ?? undefined}
                factsLine={text.factsLine ?? undefined}
                ariaLabel={[
                  option.provider ? `${option.provider} · ${option.model}` : option.model,
                  option.paused ? uiText("providerPane.picker.needsKey") : null
                ]
                  .filter(Boolean)
                  .join(", ")}
                disabled={option.paused !== undefined}
                onSelect={() => onSelect(option)}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
