/**
 * Whether there is a design to edit, export or present yet (Mac `DesignBarGate`). The one owner of
 * that question for the Design bar, so a richer "still starter content" state changes it alone.
 */

import { uiText } from "../i18n/ui-text.js";

/** Why the bar's edit, export and present controls wait; null when there is a design to act on. */
export function designBarLock(hasPage: boolean): string | null {
  return hasPage ? null : uiText("design.bar.noPage");
}
