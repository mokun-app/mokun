// Errors that the connect page shows to the user. `key` selects the localized text (`error_<key>`); `message` goes to logs and clients.
export type UserErrorKey =
  | "relayUnreachable"
  | "groupTaken"
  | "tabTaken"
  | "requestClosed"
  | "unsupportedColor";

export class UserError extends Error {
  readonly key: UserErrorKey;

  constructor(key: UserErrorKey, message: string) {
    super(message);
    this.key = key;
  }
}
