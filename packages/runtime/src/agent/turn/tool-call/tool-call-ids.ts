/**
 * Tool-call ids are the join key of the conversation (tool results,
 * trace rows). Providers and the harness's
 * structured-envelope parser number calls per turn (`structured_2_0`,
 * `lmstudio_tool_0`), so a later turn or submit repeats an id that is already
 * in history. Every inbound call list passes through here once, so an id is
 * unique for the whole conversation whatever minted it.
 */
import type {
  ProviderMessage,
  ProviderToolCall
} from "../../../provider/openai-compatible-gateway.js";

export function collectToolCallIds(messages: readonly ProviderMessage[]): Set<string> {
  const ids = new Set<string>();
  for (const message of messages) {
    for (const call of message.tool_calls ?? []) ids.add(call.id);
  }
  return ids;
}

/**
 * Renames each call whose id is already in `usedIds` (or earlier in the same
 * batch) to `<id>~<n>`, n the smallest free suffix. Fresh ids pass through
 * untouched, so unique provider ids and the KV-stable wire are never changed.
 */
export function ensureUniqueToolCallIds<T extends Pick<ProviderToolCall, "id">>(
  calls: T[],
  usedIds: ReadonlySet<string>
): T[] {
  const taken = new Set(usedIds);
  return calls.map((call) => {
    let id = call.id;
    for (let n = 1; taken.has(id); n += 1) id = `${call.id}~${n}`;
    taken.add(id);
    return id === call.id ? call : { ...call, id };
  });
}
