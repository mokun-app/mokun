/**
 * Activity labels of the tools whose result is a card in the transcript
 * (`mark_chapter`, `suggest_side_task`, `draft_email`, `suggest_followups`,
 * `show_places`): the call's own title or subject when it has one. Split out of `tool-labels.ts` by domain.
 */

import { phrase } from "../presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

/**
 * Characters of a title or subject an activity line shows.
 * @provenance design
 */
const LABEL_TITLE_MAX = 60;

function titleArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value.trim().slice(0, LABEL_TITLE_MAX) : "";
}

export function outlineToolLabelPhrase(
  toolName: string,
  args: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "mark_chapter": {
      const title = titleArg(args, "title");
      return title
        ? phrase("label.starting_chapter", { title })
        : phrase("label.starting_new_chapter");
    }
    case "suggest_side_task": {
      const title = titleArg(args, "title");
      return title
        ? phrase("label.suggesting_task", { title })
        : phrase("label.suggesting_side_task");
    }
    case "draft_email": {
      const subject = titleArg(args, "subject");
      return subject
        ? phrase("label.drafting_email_subject", { subject })
        : phrase("label.drafting_email");
    }
    case "suggest_followups":
      return phrase("label.suggesting_followups");
    case "show_places": {
      const title = titleArg(args, "title");
      return title
        ? phrase("label.showing_places_title", { title })
        : phrase("label.showing_places");
    }
    default:
      return undefined;
  }
}
