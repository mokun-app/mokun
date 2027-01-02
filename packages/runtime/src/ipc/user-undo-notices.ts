/** What the conversation learns when the user takes changes of the agent back from the app. */

import { neutralizeControlMarkers } from "../utils/control-marker-neutralizer.js";

/** What the conversation learns when the user threw uncommitted changes of a file away. */
export function gitDiscardNotice(filePath: string, what: "file" | "part"): string {
  const changes = what === "file" ? "the uncommitted changes" : "one of the uncommitted changes";
  return `[USER COMMIT] The user discarded ${changes} in ${neutralizeControlMarkers(filePath)} from the app, on purpose: do not put them back unasked, and read the file again before you rely on it.`;
}

/** What the conversation learns when the user took one answer's change of a file back, or put it in again. */
export function answerChangeNotice(paths: readonly string[], action: "undo" | "redo"): string {
  const files = neutralizeControlMarkers(paths.join(", "));
  return action === "undo"
    ? `[USER COMMIT] The user undid your change in ${files} from the app, on purpose: it is not lost, so do not put it back unasked, and read the file again before you rely on it.`
    : `[USER COMMIT] The user put the change they had undone in ${files} back in from the app. Read the file again before you rely on it.`;
}
