/**
 * The name of a connection's tab group in the user's browser. Two chats that
 * are connected at once need two names, or the user cannot tell which group a
 * tab goes to. The name travels in the browser's start arguments, so it is a
 * number, never the chat's title.
 */

const taken = new Set<string>();

/** The first free name of `base` ("Mokun", "Mokun 2", …), held until `release`. */
export function holdTabGroupName(base: string): { name: string; release: () => void } {
  let name = base;
  for (let n = 2; taken.has(name); n += 1) name = `${base} ${n}`;
  taken.add(name);
  return { name, release: () => void taken.delete(name) };
}
