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
import { Switch } from "../../ui/primitives/Switch.js";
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

/** An off-by-default switch beside the field; its help shows while it is on. */
export interface InlineToggle {
  label: string;
  help: string;
}

function InlineSwitch({
  mode,
  toggle,
  checked,
  disabled,
  onToggle
}: {
  mode: ThemeMode;
  toggle: InlineToggle;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}): JSX.Element {
  return (
    // A press must not take the focus off the field: an empty field closes on blur.
    <span
      onMouseDown={(event) => event.preventDefault()}
      style={{
        display: "inline-flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6,
        ...sizeStyle("caption")
      }}
    >
      <Switch
        mode={mode}
        size="small"
        label={toggle.label}
        checked={checked}
        disabled={disabled}
        onToggle={onToggle}
      />
      <span>{toggle.label}</span>
      {checked ? (
        <span role="status" style={{ flexBasis: "100%", color: paletteFor(mode).inkMuted }}>
          {toggle.help}
        </span>
      ) : null}
    </span>
  );
}

/** Focus returns to the chip only when the keyboard closed the field, not when a click moved on. */
function useOpenerFocus(open: boolean) {
  const opener = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!open && refocus.current) opener.current?.focus();
    refocus.current = false;
  }, [open]);
  return { opener, refocus };
}

/** The chip's text field: Enter submits, Escape cancels. */
function InlineAddField({
  mode,
  monospace,
  label,
  hint,
  value,
  disabled,
  placeholder,
  onChange,
  onCancel,
  onSubmit
}: {
  mode: ThemeMode;
  monospace: boolean | undefined;
  label: string;
  hint: string | undefined;
  value: string;
  disabled: boolean;
  placeholder: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}): JSX.Element {
  return (
    <TextField
      mode={mode}
      size="compact"
      mono={monospace}
      autoFocus
      aria-label={label}
      title={hint}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      spellCheck={false}
      style={{ width: monospace ? 200 : 170 }}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        } else if (event.key === "Enter") {
          event.preventDefault();
          onSubmit();
        }
      }}
    />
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
  toggle,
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
  toggle?: InlineToggle;
  onAdd: (value: string, choice: string | undefined, toggled: boolean) => boolean;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [choice, setChoice] = useState(choices?.[0]?.value);
  const [toggled, setToggled] = useState(false);
  const { opener, refocus } = useOpenerFocus(open);
  const close = (): void => {
    setOpen(false);
    setValue("");
    setChoice(choices?.[0]?.value);
    setToggled(false);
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
      <InlineAddField
        mode={mode}
        monospace={monospace}
        label={fieldLabel}
        hint={toggled ? undefined : hint}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={setValue}
        onCancel={() => {
          refocus.current = true;
          close();
        }}
        onSubmit={() => {
          if (!onAdd(value, choice, toggled)) return;
          refocus.current = true;
          close();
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
      {toggle ? (
        <InlineSwitch
          mode={mode}
          toggle={toggle}
          checked={toggled}
          disabled={disabled}
          onToggle={() => setToggled((on) => !on)}
        />
      ) : null}
    </span>
  );
}
