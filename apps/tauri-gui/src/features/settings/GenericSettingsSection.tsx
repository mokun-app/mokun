/**
 * Schema-driven settings pane: loads the full settings record once, renders
 * the pane's sections (schema sections, bare groups and caller-owned slots)
 * with the shared Swift row vocabulary, and saves each changed key through
 * `saveSettingsPatch` (optimistic with rollback on failure; text fields debounce
 * like Swift's 180 ms `scheduleSave`). One component for every scalar pane in
 * the app and project pages — extend `settings-schema.ts`, not this file.
 * Slots may be render functions: they get the same record and `update`, so a
 * bespoke row (role model, chat folder) never loads a second settings copy.
 * `facts` are read-only host state (e.g. `sharedChatSpace`) that conditions
 * with `source: "host"` read; a control they disable stays visible (P4).
 * Reference: `Settings/SettingsView+*.swift`.
 */

import { Fragment, useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { saveSettingsPatch } from "./save-settings-patch.js";
import { useDebouncedSave } from "./use-debounced-save.js";
import { SettingsCard, SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { ChoiceGroup } from "../../ui/primitives/ChoiceGroup.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import {
  anyConditionHolds,
  applySettingsField,
  conditionsHold,
  isSettingsField,
  type SettingsCardEntry,
  type SettingsCategorySchema,
  type SettingsDeepLinkTarget,
  type SettingsDerivedChoice,
  type SettingsField,
  type SettingsItem
} from "./settings-schema.js";
import {
  SettingsAccentLink,
  SettingsCaption,
  SettingsDeepLink,
  SettingsDivider,
  SettingsMenuRow,
  SettingsNote
} from "./settings-controls.js";
import { SettingsFieldControl } from "./SettingsFieldControl.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

/** One visible choice over several stored keys, with the description of the value picked now. */
function derivedChoiceRow(
  item: SettingsDerivedChoice,
  mode: ThemeMode,
  settings: Record<string, unknown>,
  update: SettingsRecordContext["update"]
): ReactNode {
  const value = item.read(settings);
  const pick = (next: string): void => update(item.write(settings, next));
  const text = item.detailFor?.(value);
  const detail = text ? { detail: text } : {};
  return item.control.kind === "segmented" ? (
    <ChoiceGroup
      key={item.id}
      mode={mode}
      label={item.label}
      {...detail}
      options={item.control.options.map((option) => ({ id: option.value, label: option.label }))}
      selected={value}
      onSelect={pick}
    />
  ) : (
    <SettingsMenuRow
      key={item.id}
      mode={mode}
      label={item.label}
      {...detail}
      value={value}
      options={item.control.options}
      onChange={pick}
    />
  );
}

export interface GenericSettingsActions {
  load: () => Promise<Record<string, unknown> | null>;
  save: (settings: Record<string, unknown>) => Promise<void>;
}

/** What a render-function slot sees: the pane's live record and its writer. */
export interface SettingsRecordContext {
  settings: Record<string, unknown>;
  update: (patch: Record<string, unknown>, options?: { debounce?: boolean }) => void;
}

export type SettingsSlot = ReactNode | ((context: SettingsRecordContext) => ReactNode);

export interface GenericSettingsSectionProps {
  mode: ThemeMode;
  category: SettingsCategorySchema;
  actions: GenericSettingsActions;
  /** Measured desktop fact: the sandbox floor forbids lowering `require`. */
  sandboxRequired?: boolean;
  /** Caller-owned content for `{ type: "slot" }` items and `{ slot }` entries. */
  slots?: Record<string, SettingsSlot>;
  onNavigate?: (target: SettingsDeepLinkTarget) => void;
  /** Writes a secret to the OS credential store; null = no native store. */
  onSecret?: ((key: string, value: string) => Promise<void>) | null;
  /** Read-only host state for `source: "host"` conditions. */
  facts?: Record<string, unknown>;
}

const NO_FACTS: Record<string, unknown> = {};

const TEXT_SAVE_DEBOUNCE_MS = 180;

export function GenericSettingsSection({
  mode,
  category,
  actions,
  sandboxRequired = false,
  slots = {},
  onNavigate,
  onSecret = null,
  facts = NO_FACTS
}: GenericSettingsSectionProps): JSX.Element {
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  const textSave = useDebouncedSave(TEXT_SAVE_DEBOUNCE_MS);
  const load = actions.load;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void load()
      .then((value) => {
        if (!cancelled) setSettings(value);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(unknownErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  /** Keys changed and not sent yet: a debounced edit travels with the next save. */
  const unsaved = useRef<Record<string, unknown>>({});

  const persist = async (previous: Record<string, unknown>) => {
    const patch = unsaved.current;
    unsaved.current = {};
    try {
      await saveSettingsPatch(actions, patch);
    } catch (err) {
      setSettings(previous);
      setError(unknownErrorMessage(err));
    }
  };

  const commit = (
    patch: Record<string, unknown>,
    previous: Record<string, unknown>,
    debounce: boolean
  ): void => {
    setSettings({ ...previous, ...patch });
    unsaved.current = { ...unsaved.current, ...patch };
    setError(null);
    textSave.cancel();
    if (debounce) textSave.schedule(() => void persist(previous));
    else void persist(previous);
  };

  const change = (field: SettingsField, value: unknown): void => {
    if (!settings) return;
    const next = applySettingsField(settings, field, value);
    commit({ [field.key]: next[field.key] }, settings, field.control.kind === "text");
  };

  const update: SettingsRecordContext["update"] = (patch, options) => {
    if (!settings) return;
    commit(patch, settings, options?.debounce === true);
  };

  const commitSecret = async (field: SettingsField): Promise<void> => {
    const value = secretDrafts[field.key] ?? "";
    if (!onSecret || value.length === 0) return;
    try {
      await onSecret(field.key, value);
      setSecretDrafts((drafts) => ({ ...drafts, [field.key]: "" }));
    } catch (err) {
      setError(unknownErrorMessage(err));
    }
  };

  if (loading) {
    return <SettingsCaption mode={mode}>{uiText("settings.generic.loading")}</SettingsCaption>;
  }
  if (!settings) {
    return (
      <EmptyState
        mode={mode}
        glyph="warning"
        title={uiText("settings.generic.unavailable")}
        text={error ?? uiText("settings.generic.noRecord")}
        role="alert"
      />
    );
  }

  const renderSlot = (id: string): ReactNode => {
    const slot = slots[id];
    return typeof slot === "function" ? slot({ settings, update }) : (slot ?? null);
  };

  const renderField = (field: SettingsField): ReactNode => {
    if (!conditionsHold(field.visibleWhen, settings, facts)) return null;
    const disabled =
      (field.disabledWhen ? conditionsHold(field.disabledWhen, settings, facts) : false) ||
      anyConditionHolds(field.disabledWhenAny, settings, facts);
    return (
      <SettingsFieldControl
        key={field.key}
        mode={mode}
        field={field}
        value={settings[field.key]}
        disabled={disabled}
        onChange={(value) => change(field, value)}
        sandboxRequired={sandboxRequired}
        secret={{
          draft: secretDrafts[field.key] ?? "",
          available: onSecret !== null,
          onDraft: (value) => setSecretDrafts((drafts) => ({ ...drafts, [field.key]: value })),
          onCommit: () => void commitSecret(field)
        }}
      />
    );
  };

  const renderItem = (item: SettingsItem, index: number): ReactNode => {
    if (isSettingsField(item)) return renderField(item);
    switch (item.type) {
      case "derived":
        return derivedChoiceRow(item, mode, settings, update);
      case "note": {
        if (!conditionsHold(item.visibleWhen, settings, facts)) return null;
        const link = item.link;
        return (
          <SettingsNote
            key={`note-${index}`}
            mode={mode}
            trailing={
              link && onNavigate ? (
                <SettingsAccentLink
                  mode={mode}
                  label={link.label}
                  onClick={() => onNavigate(link.target)}
                />
              ) : undefined
            }
          >
            {item.text}
          </SettingsNote>
        );
      }
      case "deeplink":
        return onNavigate ? (
          <SettingsDeepLink
            key={`link-${item.target}`}
            mode={mode}
            label={item.label}
            glyph={item.glyph}
            onClick={() => onNavigate(item.target)}
          />
        ) : null;
      case "divider":
        return <SettingsDivider key={`divider-${index}`} mode={mode} />;
      case "cardGrid":
        // Toggle rows of one card (Swift renders the pair as two rows).
        return <Fragment key={`grid-${index}`}>{item.items.map(renderField)}</Fragment>;
      case "slot":
        if (!conditionsHold(item.visibleWhen, settings, facts)) return null;
        return <Fragment key={`slot-${item.id}`}>{renderSlot(item.id)}</Fragment>;
    }
  };

  const renderEntry = (entry: SettingsCardEntry): ReactNode => {
    if ("slot" in entry) {
      return <Fragment key={`card-slot-${entry.slot}`}>{renderSlot(entry.slot)}</Fragment>;
    }
    if ("bare" in entry) {
      return (
        <SettingsCard key={`bare-${entry.bare}`} mode={mode}>
          {entry.items.map(renderItem)}
        </SettingsCard>
      );
    }
    return (
      <SettingsPaneCard
        key={entry.id}
        mode={mode}
        title={entry.title}
        {...(entry.subtitle ? { subtitle: entry.subtitle } : {})}
      >
        {entry.items.map(renderItem)}
      </SettingsPaneCard>
    );
  };

  return (
    <>
      {category.cards.map(renderEntry)}
      {error !== null ? (
        <NoticeCard mode={mode} tone="danger" role="alert" margin="0">
          {error}
        </NoticeCard>
      ) : null}
    </>
  );
}
