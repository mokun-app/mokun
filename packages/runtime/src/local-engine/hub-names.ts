/** Who made a model and who only packed it, read from names on the hub. */

import { hubReposOf, listedModel, listedRows } from "../models/models-dev-model-list.js";

const nameParts = (name: string) => name.toLowerCase().split(/[-_.]/);

export const ownerOf = (repo: string) => repo.slice(0, Math.max(0, repo.indexOf("/")));
export const nameOf = (repo: string) => repo.slice(repo.indexOf("/") + 1);

/**
 * Whether `repo` holds this very model as GGUF files. Hugging Face also lists
 * altered models as versions of the original; those say so in their name, so
 * only a name that adds nothing to the original's counts.
 */
export function onlyPacks(repo: string, baseModel: string): boolean {
  const base = nameParts(nameOf(baseModel));
  const packed = nameParts(nameOf(repo)).filter((part) => part !== "gguf");
  return [base, [...nameParts(ownerOf(baseModel)), ...base]].some(
    (parts) => parts.join("-") === packed.join("-")
  );
}

/** Account that made the model in `repo`: the original's where it is only packed, else the repository's own. */
export function makerOf(repo: string, baseModels: readonly string[]): string {
  const base = baseModels.find((candidate) => onlyPacks(repo, candidate));
  if (base) return ownerOf(base);
  const listed = listedModel([nameOf(repo)]);
  const row = listed?.exact ? listedRows().get(listed.model.canonicalId) : undefined;
  return ownerOf((row && hubReposOf(row)[0]) ?? repo);
}
