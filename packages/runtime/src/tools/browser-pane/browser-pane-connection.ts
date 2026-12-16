/**
 * What Mokun knows about a browser it only borrows (the user's own, through the
 * Mokun extension): where the connection stands, which browser it is, and the
 * errors that say why there is none. The engine reports it, the `browser` tool
 * answers with it.
 */

import { conciseError } from "./browser-pane-text.js";

/** Where Mokun stands with a browser it only borrows. */
export type BrowserPaneConnectionState =
  | "not_connected"
  | "awaiting_user"
  | "connected"
  | "disconnected_by_user"
  | "connection_ended";

/** What an engine knows about the browser it borrows; read per answer, never cached. */
export interface BrowserPaneConnection {
  readonly state: BrowserPaneConnectionState;
  /** The browser's own name ("Microsoft Edge"), once one was chosen. */
  readonly browser: string | undefined;
  /** The tab group the user drags a tab into to share it. */
  readonly tabGroup: string | undefined;
  /** How many times it connected: an answer that finds it raised reports a new connection. */
  readonly connects: number;
  /** The other browsers that have the extension too, by name. */
  readonly others: readonly string[];
  /** From now on connect to the browser called `name`; why that is not possible, or whether it is another one than now. */
  choose(name: string): Promise<{ refusal: string } | { moves: boolean }>;
  /** A `browser` call starts: the connection learns which user message it answers. */
  noteCall(): void;
}

/** Why a browser is not connected, said so that the model can act on it; never reworded on the way out. */
export class BrowserConnectError extends Error {
  constructor(
    message: string,
    readonly kind: "unavailable" | "awaiting-user" | "disconnected"
  ) {
    super(message);
    this.name = "BrowserConnectError";
  }
}

/** The sentence for an engine that did not open: a connection's own words, else a failed start. */
export function openFailure(error: unknown): string {
  return error instanceof BrowserConnectError
    ? error.message
    : `The browser could not start: ${conciseError(error)}`;
}
