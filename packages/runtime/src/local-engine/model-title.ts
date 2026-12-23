/** The name people know a model by, from its repository's. */

import { listedModel } from "../models/models-dev-model-list.js";

const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export function modelTitle(repo: string): string {
  const name = repo.slice(repo.indexOf("/") + 1).replace(/[-_.]?gguf$/i, "");
  const listed = listedModel([name]);
  // The list may know the same weights under a product's name; only the maker's own name is one people search for.
  if (listed?.exact && listed.model.name && plain(name).includes(plain(listed.model.name))) {
    return listed.model.name;
  }
  return name.replace(/[-_]+/g, " ");
}
