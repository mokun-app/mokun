/** Where a setting lives, as the user reads it: "This project › Memory", "Settings › Personalization". */

import { CUSTOMIZE_PANES, type CustomizePaneId } from "../../application/shell-modal.js";
import { uiText } from "../../i18n/ui-text.js";

const SEPARATOR = " › ";

export function customizePath(pane: CustomizePaneId): string {
  return uiText("settings.projectGroup.place", { pane: CUSTOMIZE_PANES[pane].title });
}

/** The pointer to the Import data page, where an import starts and past ones are undone. */
export function dataImportPath(): string {
  return `${uiText("nav.search.commands.settings")}${SEPARATOR}${uiText("settings.categories.dataImport.label")}`;
}
