/**
 * One comment model for every artifact the user can pin comments on — the
 * whiteboard (anchor = board element / frame / point) and HTML pages in the
 * Design tab (anchor = a picked DOM element). The anchor differs per
 * renderer; the lifecycle does not: open → (excluded) → sent → resolved.
 * DOM-free and Node-free so the whiteboard editor bundle shares it.
 */

export interface ArtifactComment<Anchor> {
  id: string;
  anchor: Anchor;
  text: string;
  author: "user" | "mokun";
  createdAt: string;
  resolved?: boolean;
  /** Left out of the next "send comments to Mokun" message. */
  excluded?: boolean;
  /** When it went to Mokun — sent comments are not sent again. */
  sentAt?: string;
  /** Stamp of the page before the change that carried the comment out; only while the runtime resolved it. */
  doneFrom?: string;
  /** A motion page's moment the pin was placed at, in seconds (the film's time); absent on every other comment. */
  at?: number;
  /** The motion scene at or before `at`; only with `at`. */
  scene?: string;
}

/** Comments a Send carries: open, included, not yet sent, written by the user, with text. */
export function sendableArtifactComments<C extends ArtifactComment<unknown>>(
  comments: readonly C[] | undefined
): C[] {
  return (comments ?? []).filter(
    (item) =>
      !item.resolved &&
      !item.excluded &&
      !item.sentAt &&
      item.author === "user" &&
      item.text.trim().length > 0
  );
}

/** Stamp the given comments as sent now. */
export function markArtifactCommentsSent<C extends ArtifactComment<unknown>>(
  comments: readonly C[],
  ids: readonly string[],
  at: string = new Date().toISOString()
): C[] {
  return comments.map((item) => (ids.includes(item.id) ? { ...item, sentAt: at } : item));
}

/** Apply a text / resolved / excluded patch; `false` flags are dropped, not stored. */
export function patchArtifactComment<C extends ArtifactComment<unknown>>(
  item: C,
  patch: Partial<Pick<C, "text" | "resolved" | "excluded" | "sentAt">>
): C {
  const next: C = { ...item, ...patch };
  if (next.resolved !== true) delete next.resolved;
  // A state the user sets is theirs; the runtime's undo watch ends with it.
  if (patch.resolved !== undefined) delete next.doneFrom;
  if (next.excluded !== true) delete next.excluded;
  return next;
}
