import { TextField } from "../../ui/primitives/TextField.js";
import { useState, type JSX } from "react";
import {
  DEFAULT_PROJECT_COLOR_ID,
  DEFAULT_PROJECT_ICON_ID
} from "../../domain/project-appearance.js";
import { Button } from "../../ui/primitives/Button.js";
import { ModalSurface } from "../../ui/primitives/Dialog.js";
import {
  paletteFor,
  type ThemeMode,
  tileSizes,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { ProjectColorPicker, ProjectIconPicker } from "./ProjectAppearancePickers.js";
import { ProjectBadge } from "./ProjectBadge.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

export interface NewProjectInput {
  name: string;
  summary: string;
  icon: string;
  color: string;
}

export function NewProjectDialog({
  mode,
  onClose,
  onCreate
}: {
  mode: ThemeMode;
  onClose: () => void;
  onCreate: (input: NewProjectInput) => Promise<void>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState(DEFAULT_PROJECT_ICON_ID);
  const [color, setColor] = useState(DEFAULT_PROJECT_COLOR_ID);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (): void => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    void onCreate({ name: trimmed, summary: "", icon, color })
      .then(onClose)
      .catch((cause: unknown) => setError(unknownErrorMessage(cause)))
      .finally(() => setBusy(false));
  };

  return (
    <ModalSurface
      mode={mode}
      label={uiText("projects.newProject.title")}
      onDismiss={onClose}
      dismissible={!busy}
      initialFocus={(panel) => panel.querySelector<HTMLInputElement>("#new-project-name")}
      panelStyle={{ width: "min(440px, calc(100vw - 48px))" }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          padding: 24
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <ProjectBadge
            mode={mode}
            iconId={icon}
            colorId={color}
            size={tileSizes.xl}
            glyphSize={iconSizes.large}
            emphasized
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <strong style={{ ...roleStyle("modalTitle"), color: palette.ink }}>
              {uiText("projects.newProject.title")}
            </strong>
            <span style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
              {uiText("projects.newProject.subtitle")}
            </span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label
            htmlFor="new-project-name"
            style={{ ...sizeStyle("caption", "semibold"), color: palette.inkMuted }}
          >
            {uiText("projects.fields.name")}
          </label>
          <TextField
            mode={mode}
            fluid
            size="large"
            id="new-project-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={uiText("projects.newProject.namePlaceholder")}
          />
          <span
            style={{ marginTop: 4, ...sizeStyle("caption", "semibold"), color: palette.inkMuted }}
          >
            {uiText("projects.newProject.appearance")}
          </span>
          <ProjectColorPicker mode={mode} selected={color} onSelect={setColor} />
          <ProjectIconPicker mode={mode} selected={icon} colorId={color} onSelect={setIcon} />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          {error ? (
            <span
              role="alert"
              style={{
                flex: 1,
                alignSelf: "center",
                ...sizeStyle("caption"),
                color: palette.danger
              }}
            >
              {error}
            </span>
          ) : null}
          <Button mode={mode} variant="secondary" onClick={onClose} disabled={busy}>
            {uiText("projects.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            type="submit"
            disabled={busy || name.trim().length === 0}
          >
            {busy ? uiText("projects.newProject.creating") : uiText("projects.newProject.create")}
          </Button>
        </div>
      </form>
    </ModalSurface>
  );
}
