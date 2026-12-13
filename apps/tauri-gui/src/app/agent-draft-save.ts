/**
 * Writing a draft to its home: a plain save, or — when the Chat tab's editor
 * changed where a saved automation lives — `moveAgent` first and the save at
 * the new place after, so a refused move changes nothing (the runtime moves the
 * file byte for byte and refuses without touching it). The code runtime's
 * automations belong to its workspace and are saved as they always were.
 */

import type { AgentsApi, AgentsResult, SavePrecondition } from "../application/agents-api.js";
import { movesFile, placeOf, type AgentDraft, type AgentPlace } from "../domain/agent-editor.js";
import type { AgentDefinitionWire } from "../domain/agent-editor.js";
import type { AgentTrust } from "../domain/agents.js";

export interface DraftSaveInput {
  draft: AgentDraft;
  definition: AgentDefinitionWire;
  precondition: SavePrecondition;
  /** The Chat tab: the draft names its home project. False: the code runtime's workspace. */
  homeChoice: boolean;
  /** The project on screen, for a save that names no home (the code runtime: none). */
  screenProjectId: string | undefined;
  /** The file was moved; the save after it may still fail. */
  onMoved?: ((place: AgentPlace) => void) | undefined;
}

export async function saveDraftAtHome(
  api: AgentsApi,
  input: DraftSaveInput
): Promise<AgentsResult<{ trust?: AgentTrust }>> {
  const { draft, definition, precondition, homeChoice } = input;
  if (!homeChoice) {
    return api.save({
      scope: draft.scope,
      projectId: input.screenProjectId,
      definition,
      ...precondition
    });
  }
  const target = placeOf(draft);
  const from = draft.placed;
  if (!from || !movesFile(draft)) {
    return api.save({
      scope: target.scope,
      projectId: target.homeProjectId,
      definition,
      ...precondition
    });
  }
  const moved = await api.move({
    name: draft.handle,
    from: { scope: from.scope, projectId: from.homeProjectId },
    to: { scope: target.scope, projectId: target.homeProjectId }
  });
  if (!moved.ok) return moved;
  input.onMoved?.(target);
  // The move is ours: the digest the editor loaded described the old place.
  const { expectedDigest: _stale, ...rest } = precondition;
  void _stale;
  const saved = await api.save({
    scope: target.scope,
    projectId: target.homeProjectId,
    definition,
    ...rest
  });
  if (!saved.ok) return saved;
  const trust = saved.value.trust ?? moved.value.trust;
  return { ok: true, value: trust ? { trust } : {} };
}
