/** The profile half of the review: name, about you, style chips and projects found. */

import type { JSX } from "react";
import { PERSONALIZATION_TEXT_LIMIT, PREFERRED_NAME_LIMIT } from "../../domain/personalization.js";
import type { ImportProfile, ImportProject, ImportStyle } from "../../domain/import-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { TextArea, TextField } from "../../ui/primitives/TextField.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { CheckRow, ImportCard } from "./ImportControls.js";
import { styleChips, type StyleKey } from "./import-selection.js";

function Field({
  mode,
  label,
  trailing,
  children
}: {
  mode: ThemeMode;
  label: string;
  trailing?: string;
  children: JSX.Element;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
          {label}
        </span>
        {trailing ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{trailing}</span>
        ) : null}
      </span>
      {children}
    </label>
  );
}

export function ImportProfileCard({
  mode,
  profile,
  style,
  removedStyle,
  projects,
  projectIds,
  showProjects,
  onProfile,
  onRemoveStyle,
  onProject
}: {
  mode: ThemeMode;
  profile: ImportProfile;
  style: ImportStyle;
  removedStyle: ReadonlySet<StyleKey>;
  projects: readonly ImportProject[];
  projectIds: ReadonlySet<string>;
  /** The archive screen already chose the projects; only a review without one asks. */
  showProjects: boolean;
  onProfile: (patch: ImportProfile) => void;
  onRemoveStyle: (key: StyleKey) => void;
  onProject: (id: string, on: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const chips = styleChips(style).filter((chip) => !removedStyle.has(chip.key));
  const about = profile.aboutUser ?? "";
  return (
    <ImportCard
      mode={mode}
      title={uiText("importAssistants.review.profile")}
      hint={uiText("importAssistants.review.profileHint")}
    >
      <Field mode={mode} label={uiText("importAssistants.review.name")}>
        <TextField
          mode={mode}
          fluid
          maxLength={PREFERRED_NAME_LIMIT}
          value={profile.preferredName ?? ""}
          onChange={(event) => onProfile({ preferredName: event.target.value })}
        />
      </Field>
      <Field
        mode={mode}
        label={uiText("importAssistants.review.about")}
        trailing={uiText("importAssistants.review.aboutCount", {
          used: about.length.toLocaleString(),
          max: PERSONALIZATION_TEXT_LIMIT.toLocaleString()
        })}
      >
        <TextArea
          mode={mode}
          fluid
          rows={4}
          maxLength={PERSONALIZATION_TEXT_LIMIT}
          value={about}
          onChange={(event) => onProfile({ aboutUser: event.target.value })}
        />
      </Field>
      {profile.responseInstructions !== undefined ? (
        <Field mode={mode} label={uiText("importAssistants.review.instructions")}>
          <TextArea
            mode={mode}
            fluid
            rows={3}
            maxLength={PERSONALIZATION_TEXT_LIMIT}
            value={profile.responseInstructions}
            onChange={(event) => onProfile({ responseInstructions: event.target.value })}
          />
        </Field>
      ) : null}
      {chips.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
            {uiText("importAssistants.review.style")}
          </span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {chips.map((chip) => (
              <Chip
                key={chip.key}
                mode={mode}
                onRemove={() => onRemoveStyle(chip.key)}
                removeLabel={uiText("importAssistants.review.removeChip", { label: chip.label })}
              >
                {chip.label}
              </Chip>
            ))}
          </div>
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {uiText("importAssistants.review.styleNote")}
          </span>
        </div>
      ) : null}
      {showProjects && projects.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
            {uiText("importAssistants.review.projects")}
          </span>
          {projects.map((project) => (
            <CheckRow
              key={project.id}
              mode={mode}
              label={project.name}
              help={uiText("importAssistants.review.projectHelp", { name: project.name })}
              checked={projectIds.has(project.id)}
              onChange={() => onProject(project.id, !projectIds.has(project.id))}
            />
          ))}
        </div>
      ) : null}
    </ImportCard>
  );
}
