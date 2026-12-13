/**
 * The Automations page's project filter: which homes the listed automations
 * have, which of them the list shows, and where a new automation starts. Pure.
 */

import type { AgentView } from "../../domain/agents.js";

/** Every project's automations. */
export const ALL_HOMES = "all";
/** The automations without a home project. */
export const NO_HOME = "none";

/** The filter value of an automation's home. */
export function homeFilterOf(agent: Pick<AgentView, "homeProjectId">): string {
  return agent.homeProjectId ?? NO_HOME;
}

/** The distinct homes of `agents`, in the order they first appear. */
export function homesInUse(agents: readonly AgentView[]): string[] {
  return [...new Set(agents.map(homeFilterOf))];
}

/** The automations the filter shows. */
export function filteredByHome(agents: readonly AgentView[], filter: string): AgentView[] {
  return filter === ALL_HOMES
    ? [...agents]
    : agents.filter((agent) => homeFilterOf(agent) === filter);
}

/** The project a new automation starts in while `filter` is on: the filtered project, else none. */
export function homeOfFilter(filter: string): string | null {
  return filter === ALL_HOMES || filter === NO_HOME ? null : filter;
}

/**
 * The handles an automation at `home` would collide with: those of its own home and the ones
 * callable from every project. Outside the Chat tab every handle counts.
 */
export function namesAtHome(
  agents: readonly AgentView[],
  home: string | null,
  homeChoice: boolean
): string[] {
  return agents
    .filter(
      (agent) => !homeChoice || agent.callable === true || (agent.homeProjectId ?? null) === home
    )
    .map((agent) => agent.name);
}
