/**
 * A provider field that saves itself: the value is committed on Return or when
 * focus leaves, Esc puts the stored value back. A value that fails its check
 * stays in the field with the problem directly under it, and is not saved.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import { TextField } from "../../ui/primitives/TextField.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

export interface CommitFieldProps {
  mode: ThemeMode;
  /** Accessible name (the visible label sits beside or above the field). */
  label: string;
  /** What is stored; the field shows it until the user types. */
  value: string;
  placeholder?: string | undefined;
  mono?: boolean;
  /** The problem with the last committed value, shown under the field. */
  error?: string | null | undefined;
  /** A quiet sentence under the field (what the value means). */
  note?: string | undefined;
  /** Chip or button row under the field. */
  children?: JSX.Element | null;
  onCommit: (value: string) => void;
}

export function CommitField({
  mode,
  label,
  value,
  placeholder,
  mono = true,
  error,
  note,
  children,
  onCommit
}: CommitFieldProps): JSX.Element {
  const palette = paletteFor(mode);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (): void => {
    if (draft !== value || error) onCommit(draft);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <TextField
        mode={mode}
        fluid
        mono={mono}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        placeholder={placeholder}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape" && draft !== value) {
            event.stopPropagation();
            setDraft(value);
          }
        }}
      />
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
      {note ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>{note}</span>
      ) : null}
      {children ?? null}
    </div>
  );
}
