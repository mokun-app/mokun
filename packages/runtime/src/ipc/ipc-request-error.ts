/**
 * An action the runtime refuses because of the request itself, not a fault in
 * handling it. `status` is the HTTP status of the answer; the message reaches
 * the client verbatim (clients match the router's own protocol text).
 */
export class IpcRequestError extends Error {
  constructor(
    readonly status: 400 | 403 | 404,
    message: string
  ) {
    super(message);
    this.name = "IpcRequestError";
  }
}
