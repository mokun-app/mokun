/**
 * Role model picked from the composer's catalog — replica of Swift
 * `SettingsCatalogModelPicker` (`SettingsPickerControls.swift`): a bezel field
 * opening the same provider-grouped list as the composer model pill (the
 * models checked in Providers) plus "Same as chat", with a "Manage models…"
 * footer. `SubAgentModelRow` is the Sub-Agents row around it
 * (Swift `subAgentsSection`).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";
import {
  enabledModelsFrom,
  liveProviderIdFrom,
  shownModelName,
  type EnabledModel
} from "../providers/provider-settings-model.js";
import type { UnavailableModelRef } from "../../domain/unavailable-models.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { bezelTriggerStyle } from "../../ui/primitives/PopupMenuButton.js";
import {
  fontStacks,
  paletteFor,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { ComposerModelsList } from "../chat/ComposerModelsList.js";
import { ComposerPopoverAnchor } from "../chat/ComposerPopover.js";
import { ComposerPickerRow } from "../chat/ComposerPickerRow.js";
import {
  catalogModelOptions,
  resolveRoleCatalogModelChoice,
  type RoleCatalogModelChoice
} from "../providers/model-catalog.js";
import type { SettingsRecordContext } from "./GenericSettingsSection.js";
import { SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { uiText } from "../../i18n/ui-text.js";

/** Swift `effectiveRoleLabel`: the provider · model a role actually runs on. */
export function effectiveRoleLabel(input: {
  provider: string;
  model: string;
  defaultProvider: string;
  defaultModel: string;
  label: (providerId: string) => string;
}): string {
  const effective = input.provider || input.defaultProvider;
  const providerLabel = input.label(effective);
  const cross = input.provider.length > 0 && input.provider !== input.defaultProvider;
  if (input.model.length === 0) {
    if (cross) return uiText("settings.rolePicker.modelRequired", { provider: providerLabel });
    return uiText("settings.rolePicker.withModel", {
      provider: providerLabel,
      model: input.defaultModel || uiText("settings.rolePicker.defaultModel")
    });
  }
  return uiText("settings.rolePicker.withModel", { provider: providerLabel, model: input.model });
}

export interface SettingsCatalogModelPickerProps {
  mode: ThemeMode;
  /** Accessible name of the field. */
  label: string;
  settings: Record<string, unknown>;
  /** Checked models a live listing proves gone; the list omits them. */
  unavailableModels?: ReadonlyArray<UnavailableModelRef> | undefined;
  provider: string;
  model: string;
  providerLabel: (providerId: string) => string;
  /** `("", "")` = inherit the chat model. */
  onSelect: (provider: string, model: string) => void;
  onManageModels?: (() => void) | undefined;
}

function fieldText(choice: RoleCatalogModelChoice, enabled: ReadonlyArray<EnabledModel>): string {
  switch (choice.kind) {
    case "sameAsChat":
      return uiText("settings.rolePicker.sameAsChat");
    case "catalog":
      return shownModelName(enabled, choice.entry.provider, choice.entry.model);
    case "unlisted":
      return shownModelName(enabled, choice.provider, choice.model);
  }
}

export function SettingsCatalogModelPicker({
  mode,
  label,
  settings,
  unavailableModels,
  provider,
  model,
  providerLabel,
  onSelect,
  onManageModels
}: SettingsCatalogModelPickerProps): JSX.Element {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  const options = useMemo(
    () => catalogModelOptions(settings, unavailableModels),
    [settings, unavailableModels]
  );
  const choice = resolveRoleCatalogModelChoice(provider, model, settings);
  const chatModel = typeof settings.defaultModel === "string" ? settings.defaultModel : "";
  const enabled = enabledModelsFrom(settings);
  const text = fieldText(choice, enabled);
  const pick = (nextProvider: string, nextModel: string): void => {
    setOpen(false);
    onSelect(nextProvider, nextModel);
  };

  return (
    <ComposerPopoverAnchor
      mode={mode}
      open={open}
      onClose={() => setOpen(false)}
      label={label}
      title={uiText("settings.rolePicker.hint")}
      width={320}
      align="end"
      side="bottom"
      footer={
        onManageModels
          ? {
              label: uiText("settings.rolePicker.manage"),
              onClick: () => {
                setOpen(false);
                onManageModels();
              }
            }
          : undefined
      }
      trigger={
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          data-popover-trigger=""
          title={text}
          onClick={() => setOpen((value) => !value)}
          className="cx-popup-trigger cx-popup-bezel"
          style={{ ...bezelTriggerStyle(mode), fontFamily: fontStacks.chrome, cursor: "default" }}
        >
          <span
            style={{
              maxWidth: 320,
              minWidth: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              ...(choice.kind === "sameAsChat"
                ? {}
                : { fontFamily: fontStacks.mono, ...sizeStyle("body", "medium") })
            }}
          >
            {text}
          </span>
          <span
            aria-hidden="true"
            style={{
              display: "inline-flex",
              color: palette.inkMuted,
              WebkitTextStroke: "0.5px currentColor"
            }}
          >
            <PhosphorGlyph id="caret-up-down" size={iconSizes.tiny} />
          </span>
        </button>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <ComposerPickerRow
          mode={mode}
          role="option"
          selected={choice.kind === "sameAsChat"}
          glyph="chat-circle"
          title={uiText("settings.rolePicker.sameAsChat")}
          subtitle={
            chatModel ? shownModelName(enabled, liveProviderIdFrom(settings), chatModel) : undefined
          }
          onSelect={() => pick("", "")}
        />
        {choice.kind === "unlisted" ? (
          <ComposerPickerRow
            mode={mode}
            role="option"
            selected
            glyph="cpu"
            title={shownModelName(enabled, choice.provider, choice.model)}
            subtitle={uiText("settings.rolePicker.unchecked", {
              provider: providerLabel(choice.provider)
            })}
            onSelect={() => setOpen(false)}
          />
        ) : null}
        <Divider mode={mode} strength="section" />
        <ComposerModelsList
          mode={mode}
          options={options}
          providerLabel={providerLabel}
          isSelected={(option) =>
            choice.kind === "catalog" &&
            option.provider === choice.entry.provider &&
            option.model === choice.entry.model
          }
          onSelect={(option) => pick(option.provider, option.model)}
        />
      </div>
    </ComposerPopoverAnchor>
  );
}

export interface SubAgentModelRowProps extends SettingsRecordContext {
  mode: ThemeMode;
  loadProviders: () => Promise<Array<{ id: string; name: string }>>;
  unavailableModels?: ReadonlyArray<UnavailableModelRef> | undefined;
  onManageModels?: (() => void) | undefined;
}

/** Sub-Agents › Helper Model: label · picker, then the effective model. */
export function SubAgentModelRow({
  mode,
  settings,
  update,
  loadProviders,
  unavailableModels,
  onManageModels
}: SubAgentModelRowProps): JSX.Element {
  const [providers, setProviders] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    void loadProviders()
      .then((entries) => {
        if (!cancelled) setProviders(entries);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [loadProviders]);

  const read = (key: string): string =>
    typeof settings[key] === "string" ? (settings[key] as string) : "";
  const provider = read("subAgentProvider");
  const model = read("subAgentModel");
  const providerLabel = (id: string): string =>
    id.length === 0
      ? uiText("settings.rolePicker.defaultProvider")
      : (providers.find((p) => p.id === id)?.name ?? id);

  return (
    <SettingsRow
      mode={mode}
      title={uiText("settings.rolePicker.model")}
      detail={uiText("settings.rolePicker.helpersUse", {
        model: effectiveRoleLabel({
          provider,
          model,
          defaultProvider: read("provider"),
          defaultModel: read("defaultModel"),
          label: providerLabel
        })
      })}
    >
      <SettingsCatalogModelPicker
        mode={mode}
        label={uiText("settings.rolePicker.helperModel")}
        settings={settings}
        unavailableModels={unavailableModels}
        provider={provider}
        model={model}
        providerLabel={providerLabel}
        onSelect={(nextProvider, nextModel) =>
          update({ subAgentProvider: nextProvider, subAgentModel: nextModel })
        }
        onManageModels={onManageModels}
      />
    </SettingsRow>
  );
}
