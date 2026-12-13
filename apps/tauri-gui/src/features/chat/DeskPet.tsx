/**
 * The desk pet with its sub-agent cups: the runtime mood drives the pet, the
 * session's running sub-agents stand beside it as cups. The cups show the
 * live agents, so they stay when the pet is turned off in Appearance.
 */

import type { JSX } from "react";
import { readCompanionMood } from "../../domain/companion-pet-behavior.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { CompanionPet } from "./CompanionPet.js";
import { SubAgentCups } from "./SubAgentCups.js";
import { useSubAgentRuns } from "./use-sub-agent-runs.js";

export function DeskPet({
  mode,
  pet,
  stream
}: {
  mode: ThemeMode;
  pet: boolean;
  stream: { messages: unknown; scalars: Record<string, unknown> };
}): JSX.Element {
  const { scalars } = stream;
  const runs = useSubAgentRuns(stream.messages, scalars.activeSubAgents);
  const cups = <SubAgentCups mode={mode} runs={runs} />;
  if (!pet) return <div className="cx-pet-perch">{cups}</div>;
  return <CompanionPet mood={readCompanionMood(scalars.companionMood)} cups={cups} />;
}
