/**
 * One Design-tab mutation through the runtime: clear the tab's error line, ask,
 * and on a refusal word it ("<failure>: <reason>", the reason as the runtime
 * worded it); on success re-read the project list. `null` = refused.
 */

import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export type DesignRequest = (
  method: string,
  params: Record<string, unknown>,
  failure: string
) => Promise<unknown>;

export function designRequest(input: {
  chatStore: ChatStore;
  refreshProjects: () => Promise<void>;
  setError: (error: string | null) => void;
}): DesignRequest {
  const { chatStore, refreshProjects, setError } = input;
  return async (method, params, failure) => {
    setError(null);
    const outcome = await chatStore.executeRaw(method, params);
    const result = outcome.kind === "ok" ? outcome.result : null;
    // `{ project: null }` is the runtime's answer for an id it does not know.
    const unknownProject = isRecord(result) && "project" in result && !isRecord(result.project);
    if (outcome.kind !== "ok" || unknownProject || (isRecord(result) && result.success === false)) {
      const reason =
        outcome.kind !== "ok"
          ? outcome.message
          : isRecord(result) && typeof result.error === "string"
            ? result.error
            : null;
      setError(
        reason
          ? uiText("app.design.failureReason", { failure, reason })
          : uiText("app.design.failure", { failure })
      );
      return null;
    }
    await refreshProjects();
    return result;
  };
}
