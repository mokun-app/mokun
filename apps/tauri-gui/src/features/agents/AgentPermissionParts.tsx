/**
 * Pieces the permission editor's sections share: the access icon (read ·
 * write · delete, delete in the danger tone), the "last used" line of a chip
 * and the dashed chip that turns into an input when it is clicked.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import {
  daysSince,
  type AgentToolAccess,
  type GrantUse
} from "../../domain/agent-grant-sections.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  type ThemeMode,
  iconSizes,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { AddChip } from "./AgentChips.js";

const ACCESS_GLYPH: Readonly<Record<AgentToolAccess, string>> = {
  read: "magnifying-glass",
  write: "pencil-simple",
  delete: "trash"
};

function accessLabel(access: AgentToolAccess): string {
  return uiText(`agents.permissions.access.${access}`);
}

/** Read · write · delete, delete in the danger tone. */
export function AccessIcon({
  mode,
  access
}: {
  mode: ThemeMode;
  access: AgentToolAccess;
}): JSX.Element {
  const palette = paletteFor(mode);
  const label = accessLabel(access);
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      style={{
        display: "inline-flex",
        color: access === "delete" ? palette.danger : palette.inkMuted
      }}
    >
      <PhosphorGlyph id={ACCESS_GLYPH[access]} size={iconSizes.inline} />
    </span>
  );
}

function lastUsedText(at: number, now: number): string {
  const days = daysSince(at, now);
  const when = new Intl.RelativeTimeFormat(formatLocale, { numeric: "auto" }).format(-days, "day");
  return uiText("agents.permissions.lastUsed", { when });
}

/**
 * The "last used" line of a chip: null for a rule not saved yet; `stale` for
 * one the runtime offers to remove, which the chip shows instead of keeping it
 * in its tooltip.
 */
export function lastUsedLine(use: GrantUse, now: number): { text: string; stale: boolean } | null {
  if (use.kind === "new") return null;
  if (use.kind === "never") return { text: uiText("agents.permissions.never"), stale: false };
  return use.unused
    ? {
        text: uiText("agents.permissions.unusedFor", { days: daysSince(use.at, now) }),
        stale: true
      }
    : { text: lastUsedText(use.at, now), stale: false };
}

/** A choice that rides along with the typed text (a site is read or operated). */
export interface InlineChoice {
  value: string;
  label: string;
}

/** The choice beside the field as quiet text radios: "Read · Operate in browser". */
function InlineChoices({
  mode,
  label,
  choices,
  value,
  onChange
}: {
  mode: ThemeMode;
  label: string;
  choices: readonly InlineChoice[];
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      role="radiogroup"
      aria-label={label}
      style={{ display: "inline-flex", alignItems: "center", gap: 6, ...sizeStyle("caption") }}
    >
      {choices.map((choice, index) => (
        <span key={choice.value} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          {index > 0 ? (
            <span aria-hidden="true" style={{ color: palette.inkMuted }}>
              ·
            </span>
          ) : null}
          <button
            type="button"
            role="radio"
            aria-checked={choice.value === value}
            onClick={() => onChange(choice.value)}
            style={{
              padding: "4px 2px",
              font: "inherit",
              fontWeight: choice.value === value ? weights.semibold : weights.regular,
              color: choice.value === value ? palette.accent : palette.inkMuted
            }}
          >
            {choice.label}
          </button>
        </span>
      ))}
    </span>
  );
}

/**
 * A dashed "+ Thing" chip that turns into a text field inside the chip flow:
 * Enter adds (with the picked choice, the first by default), Escape cancels,
 * leaving the field empty cancels too. `onAdd` returns false to keep the text.
 */
export function InlineAddChip({
  mode,
  label,
  ariaLabel,
  fieldLabel,
  placeholder,
  hint,
  disabled,
  monospace,
  choices,
  choiceLabel,
  onAdd
}: {
  mode: ThemeMode;
  label: string;
  ariaLabel: string;
  fieldLabel: string;
  placeholder: string;
  /** Said on hover over the field. */
  hint?: string;
  disabled: boolean;
  monospace?: boolean;
  choices?: readonly InlineChoice[];
  choiceLabel?: string;
  onAdd: (value: string, choice: string | undefined) => boolean;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [choice, setChoice] = useState(choices?.[0]?.value);
  const opener = useRef<HTMLButtonElement>(null);
  // Focus returns to the chip only when the keyboard closed the field, not when a click moved on.
  const refocus = useRef(false);
  useEffect(() => {
    if (!open && refocus.current) opener.current?.focus();
    refocus.current = false;
  }, [open]);
  const close = (): void => {
    setOpen(false);
    setValue("");
    setChoice(choices?.[0]?.value);
  };
  if (!open) {
    return (
      <AddChip
        ref={opener}
        mode={mode}
        label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {label}
      </AddChip>
    );
  }
  return (
    <span
      style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
      onBlur={(event) => {
        if (value.trim() === "" && !event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <TextField
        mode={mode}
        size="compact"
        mono={monospace}
        autoFocus
        aria-label={fieldLabel}
        title={hint}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        spellCheck={false}
        style={{ width: monospace ? 200 : 170 }}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            refocus.current = true;
            close();
          } else if (event.key === "Enter") {
            event.preventDefault();
            if (!onAdd(value, choice)) return;
            refocus.current = true;
            close();
          }
        }}
      />
      {choices && choice !== undefined ? (
        <InlineChoices
          mode={mode}
          label={choiceLabel ?? fieldLabel}
          choices={choices}
          value={choice}
          onChange={setChoice}
        />
      ) : null}
    </span>
  );
}
