/**
 * Under the filter bar of the all-projects Library page: one chip per project that has files
 * (its icon, name and file count). A single choice; clicking the selected chip clears it. No
 * "All projects" chip — the kind chip "All" already says it.
 */

import type { JSX } from "react";
import { SHARED_CHAT_ICON_ID } from "../../domain/project-appearance.js";
import { uiText } from "../../i18n/ui-text.js";
import { FilterChip } from "../../ui/primitives/FilterChip.js";
import { tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import type { LibraryProjectChip, LibraryProjectFilter } from "./library-projects.js";

export function LibraryProjectChips(props: {
  mode: ThemeMode;
  chips: readonly LibraryProjectChip[];
  filter: LibraryProjectFilter;
  /** The chats-without-a-project space: it wears the plain-chat icon. */
  sharedProjectIds?: ReadonlySet<string> | undefined;
}): JSX.Element | null {
  const { mode, chips, filter } = props;
  if (chips.length === 0) return null;
  return (
    <div
      role="radiogroup"
      aria-label={uiText("library.projectGroup")}
      style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
    >
      {chips.map((chip) => {
        const look = filter.appearance.get(chip.id);
        return (
          <FilterChip
            key={chip.id}
            mode={mode}
            glyph={
              <ProjectBadge
                mode={mode}
                iconId={props.sharedProjectIds?.has(chip.id) ? SHARED_CHAT_ICON_ID : look?.icon}
                colorId={look?.color}
                size={tileSizes.xs}
              />
            }
            title={chip.name}
            count={chip.count}
            selected={chip.id === filter.selected}
            clearLabel={uiText("library.showAllProjects")}
            onSelect={(on) => filter.onSelect(on ? chip.id : null)}
          />
        );
      })}
    </div>
  );
}
