/** The IPC calls behind a code project's Hooks page. */

import { useMemo } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { readProjectHooksPayload } from "../domain/project-hooks.js";
import { readSkillHookApprovals } from "../domain/settings-extras.js";
import type { ProjectHooksActions } from "../features/settings/ProjectHooksPage.js";
import { uiText } from "../i18n/ui-text.js";

type Params = Record<string, unknown> | undefined;

export function useProjectHooksActions(chatStore: ChatStore): ProjectHooksActions {
  return useMemo(() => {
    const call = async (method: string, params: Params, failed: string): Promise<unknown> => {
      const outcome = await chatStore.executeRaw(method, params);
      if (outcome.kind !== "ok") throw new Error(outcome.message || failed);
      return outcome.result;
    };
    const hooks = async (...args: Parameters<typeof call>) =>
      readProjectHooksPayload(await call(...args));
    return {
      load: () => hooks("getProjectHooks", undefined, uiText("app.errors.loadHooks")),
      save: (json) => hooks("updateProjectHooks", { json }, uiText("app.errors.saveHooks")),
      allow: (sourceId, hash) =>
        hooks("trustHookSource", { sourceId, hash }, uiText("app.errors.approveHooks")),
      turn: (hookId, on) =>
        hooks(
          "switchProjectHook",
          hookId === null ? { on } : { hookId, on },
          uiText("app.errors.saveHooks")
        ),
      loadSkillApprovals: async () =>
        readSkillHookApprovals(
          await call("listSkillHookTrust", undefined, uiText("app.errors.loadSkillHookApprovals"))
        ),
      revokeSkillApproval: async (skillId) => {
        const result = await call(
          "revokeSkillHookTrust",
          { skillId },
          uiText("app.errors.revokeSkillHookApproval")
        );
        return isRecord(result) && result.revoked === true;
      }
    };
  }, [chatStore]);
}
