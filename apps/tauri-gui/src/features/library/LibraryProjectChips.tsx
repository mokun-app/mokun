/**
 * Under the filter bar of the all-projects Library page: one chip per project that has files
 * (its icon, name and file count). A single choice; clicking the selected chip clears it. No
 * "All projects" chip — the kind chip "All" already says it.
 */

import type { JSX } from "react";
import { formatLocale } from "../../domain/ui-locale.js";
import { SHARED_CHAT_ICON_ID } from "../../domain/project-appearance.js";
import { uiText } from "../../i18n/ui-text.js";
import { Chip } from "../../ui/primitives/Chip.js";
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
        const selected = chip.id === filter.selected;
        return (
          <Chip
            key={chip.id}
            mode={mode}
            radio
            size="compact"
            selected={selected}
            onClick={() => filter.onSelect(selected ? null : chip.id)}
          >
            <ProjectBadge
              mode={mode}
              iconId={props.sharedProjectIds?.has(chip.id) ? SHARED_CHAT_ICON_ID : look?.icon}
              colorId={look?.color}
              size={tileSizes.xs}
            />
            {`${chip.name} ${chip.count.toLocaleString(formatLocale)}`}
          </Chip>
        );
      })}
    </div>
  );
}
