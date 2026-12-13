/**
 * "All models": every checked model across providers, grouped by provider with
 * a link to that provider's settings. A model can be renamed in place (Return
 * saves, Esc cancels) or taken out of the chat menu; those actions appear on
 * hover and focus only.
 */

import type { JSX } from "react";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import { uiText } from "../../i18n/ui-text.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  iconSizes,
  paletteFor,
  radii,
  roleStyle,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { AllModelsRow } from "./AllModelsRow.js";
import type { EnabledModel } from "./provider-settings-model.js";

export interface AllModelsDetailProps {
  mode: ThemeMode;
  enabledModels: ReadonlyArray<EnabledModel>;
  providerName: (providerId: string) => string;
  /** The runtime's picker list: context windows and paused state per model. */
  choices: ReadonlyArray<ModelChoiceRef> | null;
  onRename: (providerId: string, model: string, label: string) => void;
  onRemove: (providerId: string, model: string) => void;
  onOpenProvider: (providerId: string) => void;
}

function groupByProvider(list: ReadonlyArray<EnabledModel>): Array<[string, EnabledModel[]]> {
  const groups = new Map<string, EnabledModel[]>();
  for (const entry of list)
    groups.set(entry.provider, [...(groups.get(entry.provider) ?? []), entry]);
  return [...groups.entries()];
}

export function AllModelsDetail({
  mode,
  enabledModels,
  providerName,
  choices,
  onRename,
  onRemove,
  onOpenProvider
}: AllModelsDetailProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <h2 style={{ ...roleStyle("sectionTitle"), color: palette.ink, margin: 0 }}>
          {uiText("providerPane.list.allModels")}
        </h2>
        <span style={tierStyle(mode, "detail")}>{uiText("providerPane.all.subtitle")}</span>
      </header>
      {enabledModels.length === 0 ? (
        <EmptyState
          mode={mode}
          glyph="stack"
          title={uiText("providerPane.all.emptyTitle")}
          text={uiText("providerPane.all.emptyBody")}
        />
      ) : null}
      {groupByProvider(enabledModels).map(([providerId, entries]) => (
        <section
          key={providerId}
          aria-label={providerName(providerId)}
          style={{ display: "flex", flexDirection: "column", gap: 6 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0 }}>
              <ProviderIcon
                id={providerId}
                size={iconSizes.control}
                isActive
                accent={palette.accent}
                muted={palette.inkMuted}
              />
            </span>
            <h3 style={{ ...tierStyle(mode, "group"), margin: 0 }}>{providerName(providerId)}</h3>
            <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
              {entries.length}
            </span>
            <span style={{ flex: 1 }} />
            <ToolbarButton
              mode={mode}
              label={uiText("providerPane.all.providerSettings")}
              glyph="gear"
              onClick={() => onOpenProvider(providerId)}
            />
          </div>
          <div
            role="list"
            style={{
              borderRadius: radii.card,
              background: palette.panelBackground,
              border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
            }}
          >
            {entries.map((entry, index) => (
              <AllModelsRow
                key={entry.model}
                mode={mode}
                entry={entry}
                choice={choices?.find(
                  (choice) => choice.provider === entry.provider && choice.model === entry.model
                )}
                first={index === 0}
                onRename={(label) => onRename(entry.provider, entry.model, label)}
                onRemove={() => onRemove(entry.provider, entry.model)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
