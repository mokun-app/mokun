/**
 * "New project…" under the folder choice of "Open in Design": a row that
 * unfolds into a name field. Creating is the panel flow's job (it owns busy
 * and the refusal line); this row only collects the name, so it sits outside
 * the radiogroup and the radios keep their roving focus.
 */

import { useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { iconSizes, paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { TextField } from "../../ui/primitives/TextField.js";

export function OpenInDesignNewProject(props: {
  mode: ThemeMode;
  /** Resolves to whether the project now exists (the row then folds back). */
  onCreate: (name: string) => Promise<boolean>;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const [name, setName] = useState<string | null>(null);

  if (name === null) {
    return (
      <button
        type="button"
        className="cx-hover-row"
        aria-expanded={false}
        onClick={() => setName("")}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          marginTop: 2,
          padding: "6px 8px",
          borderRadius: radii.row,
          textAlign: "start",
          color: palette.ink,
          ...sizeStyle("bodySmall", "medium")
        }}
      >
        <PhosphorGlyph id="plus" size={iconSizes.toolbar} />
        {uiText("designFolders.openInDesign.newProject")}
      </button>
    );
  }

  const trimmed = name.trim();
  return (
    <form
      aria-label={uiText("designFolders.dialog.newTitle")}
      onSubmit={(event) => {
        event.preventDefault();
        if (!trimmed) return;
        void props.onCreate(trimmed).then((created) => {
          if (created) setName(null);
        });
      }}
      style={{ display: "flex", gap: 6, marginTop: 4 }}
    >
      <TextField
        mode={mode}
        fluid
        autoFocus
        aria-label={uiText("designFolders.dialog.nameLabel")}
        placeholder={uiText("designFolders.dialog.namePlaceholder")}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          // Folds the row only; the popover or dialog around it stays.
          event.preventDefault();
          event.stopPropagation();
          setName(null);
        }}
        style={{ flex: 1 }}
      />
      <Button mode={mode} size="compact" variant="primary" type="submit" disabled={!trimmed}>
        {uiText("designFolders.dialog.newButton")}
      </Button>
    </form>
  );
}
