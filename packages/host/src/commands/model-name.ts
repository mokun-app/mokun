// A model as typed on a command line: an id, or `provider/model` where two
// providers serve the same one (the terminal client's `-m` names them alike).

export interface ModelName {
  provider: string;
  model: string;
}

/** What the default provider lists, for a model that is not in the chat menu. */
export interface ListedModels {
  provider: string;
  models: readonly string[];
}

/** Names an unknown one is answered with. @provenance design */
const NEAREST_SHOWN = 5;

const wordsOf = (name: string): string[] => name.toLowerCase().split(/[^a-z0-9]+/);

/** The names that share most with what was typed, and where the rest is listed. */
function nearest(wanted: string, known: readonly string[]): string {
  const typed = new Set(wordsOf(wanted));
  const shared = (name: string) => wordsOf(name).filter((word) => typed.has(word)).length;
  if (known.length <= NEAREST_SHOWN) return `, there are: ${known.join(", ")}`;
  const first = known.toSorted((a, b) => shared(b) - shared(a)).slice(0, NEAREST_SHOWN);
  return `, the closest are: ${first.join(", ")} (\`mokun models list\` shows all)`;
}

const fullName = (entry: ModelName): string => `${entry.provider}/${entry.model}`;

export async function resolveModelName(
  wanted: string,
  choices: readonly ModelName[],
  listedByDefault: () => Promise<ListedModels>
): Promise<ModelName | { error: string }> {
  const exact = choices.find((entry) => fullName(entry) === wanted);
  if (exact) return { provider: exact.provider, model: exact.model };
  const matches = choices.filter((entry) => entry.model === wanted);
  if (matches.length > 1) {
    return {
      error: `several providers list ${wanted}, use one of: ${matches.map(fullName).join(", ")}`
    };
  }
  if (matches[0]) return { provider: matches[0].provider, model: wanted };
  const listed = await listedByDefault();
  if (listed.models.includes(wanted)) return { provider: listed.provider, model: wanted };
  const known = [
    ...choices.map(fullName),
    ...listed.models.filter((id) => !choices.some((entry) => entry.model === id))
  ];
  return {
    error: `there is no model ${wanted}${
      known.length > 0 ? nearest(wanted, known) : " (`mokun models list` shows them)"
    }`
  };
}
