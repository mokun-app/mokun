/**
 * Friendly names for spawned sub-agents: coffee drinks — speakable, one word,
 * none of them a code term, so a name in model text or a rail row never reads
 * as a diff, cache or stack.
 */
const SUB_AGENT_NAMES = [
  "Espresso",
  "Ristretto",
  "Lungo",
  "Doppio",
  "Cortado",
  "Macchiato",
  "Latte",
  "Cappuccino",
  "Affogato",
  "Americano",
  "Breve",
  "Piccolo",
  "Galao",
  "Corretto",
  "Romano",
  "Cafezinho",
  "Marocchino",
  "Cortadito",
  "Bombon",
  "Mazagran",
  "Frappe",
  "Freddo",
  "Dalgona",
  "Espressino"
];

/** Each drink with the icon key clients draw its cup from (`contracts/sub-agent-icons.json`). */
export const SUB_AGENT_DRINKS: readonly { name: string; key: string }[] = SUB_AGENT_NAMES.map(
  (name) => ({ name, key: name.toLowerCase() })
);

// @provenance external
const FNV_OFFSET_BASIS = 0x811c9dc5;
// @provenance external
const FNV_PRIME = 0x01000193;

/** FNV-1a over UTF-16 code units: a stable, platform-independent hash of an identifier. */
function stableHash(value: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < value.length; index++) {
    hash = Math.imul(hash ^ value.charCodeAt(index), FNV_PRIME) >>> 0;
  }
  return hash;
}

/**
 * The cup drawn for an agent: its drink when the name is one (the `_N`
 * generation suffix dropped), else a stable pick by the full name, so a
 * project agent's own name keeps one cup across runs and clients.
 */
export function subAgentIconKey(name: string): string {
  const base = name.replace(/_\d+$/, "");
  const drink = SUB_AGENT_DRINKS.find((entry) => entry.name.toLowerCase() === base.toLowerCase());
  return (drink ?? SUB_AGENT_DRINKS[stableHash(name) % SUB_AGENT_DRINKS.length]!).key;
}

let nameIndex = 0;

/** Generate the next sub-agent display name (cycles with `_N` after one pass). */
export function generateSubAgentName(): string {
  const generation = Math.floor(nameIndex / SUB_AGENT_NAMES.length);
  const name = SUB_AGENT_NAMES[nameIndex % SUB_AGENT_NAMES.length]!;
  nameIndex++;
  return generation === 0 ? name : `${name}_${generation}`;
}
