import { followUpsFromArgs } from "../../../agent/presentation/follow-ups.js";
import { placesFromArgs } from "../../../agent/presentation/places.js";

/**
 * `suggest_followups` and `show_places`. The step's presentation carries the
 * card (built from the same args); the result only confirms. Null when `name`
 * is not handled here.
 */
export function handleChatCardTool(name: string, args: Record<string, unknown>): string | null {
  if (name === "suggest_followups") {
    if (!followUpsFromArgs(args)) {
      return JSON.stringify({
        success: false,
        error: "suggest_followups requires at least one non-empty suggestion."
      });
    }
    return JSON.stringify({ success: true, note: "Shown to the user as follow-up chips." });
  }
  if (name === "show_places") {
    const places = placesFromArgs(args);
    if (!places) {
      return JSON.stringify({
        success: false,
        error: "show_places requires at least one place with a name."
      });
    }
    return JSON.stringify({
      success: true,
      places: places.places.map((place) => place.name),
      note: "Shown to the user as a map card with Apple Maps / Google Maps buttons; do not repeat the addresses as a list unless asked."
    });
  }
  return null;
}
