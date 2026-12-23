/**
 * Settings › Allowed Commands — replica of Swift `allowedCommandsSection`:
 * the app-wide auto-approval allowlist (prefix/exact match) as
 * `AllowedCommandsGrid` chips (each clamped to the row width, command on one
 * line with an end ellipsis and the full text as tooltip), an add field and
 * the explanatory note.
 * Mutates through `addAllowedCommands` / `removeAllowedCommands`.
 */

import { useEffect, useState, type JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { SettingsButton, SettingsCaption, SettingsNote, SettingsRow } from "./settings-controls.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextField } from "../../ui/primitives/TextField.js";

export interface AllowedCommandsActions {
  load: () => Promise<string[]>;
  add: (prefixes: string[]) => Promise<{ success: boolean; reason?: string }>;
  remove: (prefixes: string[]) => Promise<{ success: boolean; reason?: string }>;
}

export interface AllowedCommandsSettingsProps {
  mode: ThemeMode;
  actions: AllowedCommandsActions;
}

function parsePrefixes(input: string): string[] {
  return input
    .split(/[\n,]/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

interface AllowedCommandChipProps {
  mode: ThemeMode;
  command: string;
  disabled: boolean;
  onRemove: () => void;
}

/** One allowlist entry, capped at the row width: the command truncates, × stays. */
function AllowedCommandChip({
  mode,
  command,
  disabled,
  onRemove
}: AllowedCommandChipProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        maxWidth: "100%",
        minWidth: 0,
        boxSizing: "border-box",
        padding: "6px 10px",
        borderRadius: radii.row,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`,
        background: withAlpha(palette.panelMuted, 0.8)
      }}
    >
      <span
        title={command}
        style={{
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontFamily: fontStacks.mono,
          ...sizeStyle("bodySmall"),
          color: palette.ink
        }}
      >
        {command}
      </span>
      <button
        type="button"
        aria-label={uiText("settings.allowedCommands.remove", { command })}
        title={uiText("settings.allowedCommands.removeHint", { command })}
        disabled={disabled}
        onClick={onRemove}
        style={{ display: "inline-flex", flexShrink: 0, color: palette.inkMuted }}
      >
        <PhosphorGlyph id="x" size={iconSizes.chevron} />
      </button>
    </li>
  );
}

export function AllowedCommandsSettings({
  mode,
  actions
}: AllowedCommandsSettingsProps): JSX.Element {
  const [commands, setCommands] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = actions.load;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void load()
      .then((value) => {
        if (!cancelled) setCommands(value);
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

  const mutate = async (
    operation: (prefixes: string[]) => Promise<{ success: boolean; reason?: string }>,
    prefixes: string[]
  ): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const result = await operation(prefixes);
      if (!result.success) {
        setError(result.reason ?? uiText("settings.allowedCommands.updateFailed"));
        return false;
      }
      setCommands(await load());
      return true;
    } catch (err) {
      setError(unknownErrorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (): Promise<void> => {
    const prefixes = parsePrefixes(draft);
    if (prefixes.length === 0) return;
    // What was not added stays in the field to be fixed or retried.
    if (await mutate(actions.add, prefixes)) setDraft("");
  };

  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.allowedCommands.title")}>
      {loading ? (
        <SettingsCaption mode={mode}>{uiText("settings.common.loading")}</SettingsCaption>
      ) : commands.length === 0 ? (
        <SettingsRow
          mode={mode}
          title={uiText("settings.allowedCommands.empty")}
          detail={uiText("settings.allowedCommands.emptyDetail")}
        />
      ) : (
        <ul
          aria-label={uiText("settings.allowedCommands.listLabel")}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            minWidth: 0,
            display: "flex",
            flexWrap: "wrap",
            gap: 6
          }}
        >
          {commands.map((command) => (
            <AllowedCommandChip
              key={command}
              mode={mode}
              command={command}
              disabled={busy}
              onRemove={() => void mutate(actions.remove, [command])}
            />
          ))}
        </ul>
      )}
      <SettingsNote mode={mode}>{uiText("settings.allowedCommands.note")}</SettingsNote>
      <SettingsRow mode={mode} title={uiText("settings.allowedCommands.addPrefix")}>
        <TextField
          size="settings"
          mode={mode}
          aria-label={uiText("settings.allowedCommands.addLabel")}
          placeholder={uiText("settings.allowedCommands.placeholder")}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void add();
          }}
          style={{ width: 300 }}
        />
        <SettingsButton
          mode={mode}
          disabled={busy || parsePrefixes(draft).length === 0}
          onClick={() => void add()}
        >
          {uiText("settings.common.add")}
        </SettingsButton>
      </SettingsRow>
      <SettingsNote mode={mode}>{uiText("settings.allowedCommands.alwaysNote")}</SettingsNote>
      {error !== null ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
    </SettingsPaneCard>
  );
}
