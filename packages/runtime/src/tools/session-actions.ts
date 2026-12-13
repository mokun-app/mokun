import {
  handlerForSelector,
  resolveFrontdoorName,
  type FrontdoorSelector
} from "./tool-selectors.js";

/** Canonical `session` actions and the handlers that implement them. */
export const SESSION_ACTION_HANDLERS: Readonly<Record<string, string>> = {
  list: "list_sessions",
  read: "read_session",
  send: "send_session_message",
  suggest: "suggest_side_task"
};

export const SESSION_FRONTDOOR: FrontdoorSelector = {
  tool: "session",
  keys: ["action"],
  handlers: SESSION_ACTION_HANDLERS
};

/** Resolve a canonical action to its handler name. */
export function resolveSessionHandlerName(action: unknown): string | undefined {
  return handlerForSelector(SESSION_ACTION_HANDLERS, action);
}

/**
 * The handler a call actually runs: `session` resolves through its `action`;
 * every other name is its own handler. Name-keyed session checks (incognito
 * refusal, provenance, dry run, labels, presentation) go through this so the
 * frontdoor and the legacy names are classified identically.
 */
export function resolveEffectiveSessionToolName(name: string, args: unknown): string {
  return resolveFrontdoorName(SESSION_FRONTDOOR, name, args);
}
