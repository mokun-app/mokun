/**
 * Where an automation lives (`saveAgent` / `moveAgent`): the words of a
 * refusal of the home project or of a move. The runtime refuses with a code and
 * changes nothing; the client words the code in the UI language and falls back
 * to the runtime's own sentence for a code it does not know.
 */

import { uiText } from "../i18n/ui-text.js";
import type { AgentErrorCode } from "./agents-api-support.js";
import { isSharedChatProject } from "./session-move.js";
import type { ChatProjectSummary } from "./session-store.js";

/** The projects an automation can live in: every chat project (the shared space is "no project", a design cannot hold one). */
export function agentHomeProjects(projects: readonly ChatProjectSummary[]): ChatProjectSummary[] {
  return projects.filter(
    (project) => !project.design && project.archived !== true && !isSharedChatProject(project)
  );
}

const REFUSAL_KEYS = {
  agent_not_found: "agents.editor.homeRefusal.notFound",
  agent_exists: "agents.editor.homeRefusal.exists",
  agent_running: "agents.editor.homeRefusal.running",
  same_home: "agents.editor.homeRefusal.sameHome",
  needs_trust: "agents.editor.homeRefusal.needsTrust",
  callable_needs_no_project: "agents.editor.homeRefusal.needsNoProject",
  project_not_found: "agents.editor.homeRefusal.projectNotFound",
  project_archived: "agents.editor.homeRefusal.projectArchived",
  project_design: "agents.editor.homeRefusal.projectDesign"
} as const;

/** The refusal in words, or null for a code this client has no wording for. */
export function homeRefusalText(code: AgentErrorCode | undefined): string | null {
  const key = code && code in REFUSAL_KEYS ? REFUSAL_KEYS[code as keyof typeof REFUSAL_KEYS] : null;
  return key ? uiText(key) : null;
}
