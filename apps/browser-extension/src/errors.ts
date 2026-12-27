// Errors that the connect page shows to the user. `key` selects the localized text; `message` goes to logs and clients.
import type { MessageKey } from "./i18n";

export type UserErrorKey =
  "relayUnreachable" | "groupTaken" | "tabTaken" | "requestClosed" | "unsupportedColor";

export const USER_ERROR_MESSAGES: Record<UserErrorKey, MessageKey> = {
  relayUnreachable: "errorRelayUnreachable",
  groupTaken: "errorGroupTaken",
  tabTaken: "errorTabTaken",
  requestClosed: "errorRequestClosed",
  unsupportedColor: "errorUnsupportedColor"
};

export class UserError extends Error {
  readonly key: UserErrorKey;

  constructor(key: UserErrorKey, message: string) {
    super(message);
    this.key = key;
  }
}
