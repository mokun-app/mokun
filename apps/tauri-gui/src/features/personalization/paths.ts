/** Where a setting lives, as the user reads it: "Settings › Import data". */

import { uiText } from "../../i18n/ui-text.js";

const SEPARATOR = " › ";

/** The pointer to the Import data page, where an import starts and past ones are undone. */
export function dataImportPath(): string {
  return `${uiText("nav.search.commands.settings")}${SEPARATOR}${uiText("settings.categories.dataImport.label")}`;
}
