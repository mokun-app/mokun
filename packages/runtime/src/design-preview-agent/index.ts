/**
 * `@mokun/runtime/design-preview-agent` — what a client hosting the native
 * Design preview imports: the wire types and their tolerant decoders. The
 * agent itself reaches the page through the runtime route (`?view=design`).
 */

export * from "./protocol.js";
export * from "./protocol-agent-message.js";
export * from "./protocol-host-message.js";
