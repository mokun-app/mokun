/** The small pieces the import screens share: a card, a tick row, a radio row. */

import type { CSSProperties, JSX, ReactNode } from "react";
import { paletteFor, radii, sizeStyle, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

export function ImportCard({
  mode,
  title,
  hint,
  children,
  style
}: {
  mode: ThemeMode;
  title: string;
  hint?: string;
  children: ReactNode;
  style?: CSSProperties;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={title}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: 16,
        borderRadius: radii.card,
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`,
        minWidth: 0,
        ...style
      }}
    >
      <header style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, ...sizeStyle("sectionTitle", "semibold"), color: palette.ink }}>
          {title}
        </h2>
        {hint ? (
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>{hint}</span>
        ) : null}
      </header>
      {children}
    </section>
  );
}

interface ChoiceRowProps {
  mode: ThemeMode;
  label: string;
  help?: string | undefined;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  /** Trailing content of the row (a flag pill). */
  trailing?: ReactNode;
}

function ChoiceRow({
  mode,
  type,
  name,
  label,
  help,
  checked,
  disabled = false,
  onChange,
  trailing
}: ChoiceRowProps & { type: "checkbox" | "radio"; name?: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <label
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        opacity: disabled ? 0.6 : 1
      }}
    >
      <input
        type={type}
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        style={{ marginTop: 4, accentColor: palette.accentFill, flexShrink: 0 }}
      />
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ ...sizeStyle("body"), color: palette.ink }}>{label}</span>
        {help ? (
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>{help}</span>
        ) : null}
      </span>
      {trailing}
    </label>
  );
}

export function CheckRow(props: ChoiceRowProps): JSX.Element {
  return <ChoiceRow {...props} type="checkbox" />;
}

export function RadioRow(props: ChoiceRowProps & { name: string }): JSX.Element {
  return <ChoiceRow {...props} type="radio" />;
}

/** A radio group with its question as the accessible name. */
export function RadioGroupBlock({
  mode,
  question,
  hint,
  children
}: {
  mode: ThemeMode;
  question: string;
  hint?: string;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="radiogroup"
      aria-label={question}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <strong style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>{question}</strong>
        {hint ? (
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>{hint}</span>
        ) : null}
      </div>
      {children}
    </div>
  );
}
