/**
 * What one model row of the picker says, from the id and the runtime's optional facts for it (Swift
 * `ModelRowText`): the readable name else the id, the id as quiet text under a readable name, and one
 * facts line from the present facts only. No client label table, no id prettifying.
 */

import { composerModelDisplayName } from "../../domain/composer-affordances.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ProviderModelOption } from "../providers/model-catalog.js";
import { compactNumber } from "./ComposerContextPopover.js";

export interface ModelRowText {
  title: string;
  /** The id under the readable name; null when the id itself is the title. */
  idLine: string | null;
  factsLine: string | null;
}

export function modelRowText(option: ProviderModelOption): ModelRowText {
  const name = option.displayName?.trim() ?? "";
  const facts: string[] = [];
  if (option.paused) facts.push(uiText("providerPane.picker.needsKey"));
  if (option.contextTokens !== undefined && option.contextTokens > 0) {
    facts.push(uiText("chat.pickers.modelContext", { size: compactNumber(option.contextTokens) }));
  }
  if (option.hosting === "local") facts.push(uiText("chat.pickers.modelLocal"));
  if (option.loaded === false) facts.push(uiText("chat.pickers.modelNotLoaded"));
  return {
    title: name.length > 0 ? name : composerModelDisplayName(option.model),
    idLine: name.length > 0 ? option.model : null,
    factsLine: facts.length > 0 ? facts.join(" · ") : null
  };
}
