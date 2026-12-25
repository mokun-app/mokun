/**
 * One-time wiring of a controller's collaborators: the code-repair session's
 * view of the live orchestrator and the skill-hook consent source.
 */

import type { AgentStore } from "../store/agent-store.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";
import { SkillHookConsent } from "../../skills/skill-hook-consent.js";

/** The code-repair session asks the live orchestrator, whichever one is current. */
export function wireCodeRepairSession(
  deps: Pick<AgentControllerDeps, "codeRepairSession">,
  session: ControllerSessionState
): void {
  deps.codeRepairSession?.setRecoveryAuthorizer?.((input) =>
    session.currentOrchestrator?.authorizeRollbackRecovery(input)
  );
  deps.codeRepairSession?.setDiagnosticRollbackArmed?.(
    () => session.currentOrchestrator?.isDiagnosticRollbackArmed() ?? true
  );
  deps.codeRepairSession?.setToolOffer?.(
    (name) => session.currentOrchestrator?.offersTool(name) ?? false
  );
}

/**
 * Active project skills contribute their `hooks:` to the project runner,
 * each only after the user approved that skill package (asked via the
 * GUI question channel); an answer re-renders the skill's hooks notice.
 */
export function wireSkillHookConsent(
  deps: Pick<
    AgentControllerDeps,
    | "hookRunner"
    | "mcpConfiguredServerNames"
    | "mcpConnectedServerNames"
    | "mcpTools"
    | "parkUserInput"
    | "skillService"
  >,
  store: AgentStore
): void {
  const { hookRunner, skillService } = deps;
  if (!hookRunner || !skillService) return;
  hookRunner.setSkillHookSource(
    new SkillHookConsent({
      activeSkills: () => skillService.getActiveSkillHookOwners(),
      ask: deps.parkUserInput,
      onDecision: () => skillService.clearCache(),
      // An approval that could not be pinned keeps the hooks off — say so.
      notify: (notice) => store.applyNotice("skill_hook_consent", notice),
      // Read live: MCP servers come and go without rebuilding the source.
      mcpServerIds: () => [
        ...(deps.mcpConfiguredServerNames ?? []),
        ...(deps.mcpConnectedServerNames ?? []),
        ...(deps.mcpTools ?? []).flatMap((tool) => (tool.serverId ? [tool.serverId] : []))
      ]
    })
  );
}
