/**
 * The first chip of the composer's context strip in a chat that belongs to a chat project: the
 * project's badge and name. Its menu says what the project puts into this chat and leads to where each
 * piece is edited in the project's home (Swift `ComposerProjectTag`).
 */

import { useState, type JSX } from "react";
import type { ProjectHomeSection } from "../../application/project-home.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import { MenuTileRow } from "../../ui/primitives/MenuTileRow.js";
import { tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import { composerProjectRows, type ComposerProjectRow } from "./composer-project-tag.js";
import { ComposerPopoverAnchor } from "./ComposerPopover.js";

export interface ComposerProjectTagProps {
  mode: ThemeMode;
  project: ChatProjectSummary;
  /** The project's standing instructions; read when the menu opens. */
  loadInstructions: () => Promise<string | null>;
  onOpen: (section: ProjectHomeSection) => void;
}

const ROW_GLYPH: Readonly<Record<ComposerProjectRow["id"], string>> = {
  instructions: "text-align-left",
  files: "magnifying-glass",
  workingFolder: "folder",
  designSystem: "sparkle"
};

export function ComposerProjectTag(props: ComposerProjectTagProps): JSX.Element {
  const { mode, project } = props;
  const [open, setOpen] = useState(false);
  const [instructions, setInstructions] = useState<string | null>(null);
  const active = uiText("projectHome.tag.active", { name: project.name });
  return (
    <li style={{ display: "inline-flex", listStyle: "none" }}>
      <ComposerPopoverAnchor
        mode={mode}
        open={open}
        onClose={() => setOpen(false)}
        align="start"
        width={320}
        label={active}
        title={active}
        trigger={
          <button
            type="button"
            aria-label={active}
            aria-expanded={open}
            data-popover-trigger=""
            className="cx-ctx-chip cx-chip"
            style={{ ...chipStyle(mode, { tone: "neutral" }), cursor: "default" }}
            onClick={() => {
              if (!open) {
                void props
                  .loadInstructions()
                  .then(setInstructions)
                  .catch(() => undefined);
              }
              setOpen(!open);
            }}
          >
            <ProjectBadge
              mode={mode}
              iconId={project.icon}
              colorId={project.color}
              size={tileSizes.xs}
            />
            <span className="cx-chip-label">{project.name}</span>
          </button>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {composerProjectRows(project, instructions).map((row) => (
            <MenuTileRow
              key={row.id}
              mode={mode}
              glyph={ROW_GLYPH[row.id]}
              title={row.title}
              subtitle={row.value}
              onSelect={() => {
                setOpen(false);
                props.onOpen(row.section);
              }}
            />
          ))}
        </div>
      </ComposerPopoverAnchor>
    </li>
  );
}
