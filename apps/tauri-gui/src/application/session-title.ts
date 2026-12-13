import { uiText } from "../i18n/ui-text.js";

/** A chat's label everywhere a client lists one; an absent or blank title reads the same. */
export function chatDisplayTitle(title: string | null | undefined): string {
  return title?.trim() || uiText("sessions.row.untitled");
}
