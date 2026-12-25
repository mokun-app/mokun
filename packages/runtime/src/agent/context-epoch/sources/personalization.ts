import { UNAVAILABLE } from "../types.js";
import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";
import {
  normalizePersonalization,
  renderPersonalization
} from "../../../settings/personalization.js";
import type { PersonalizationSettings } from "../../../settings/app-settings.js";

export const MOKUN_PERSONALIZATION_KEY = "mokun/personalization";

export type PersonalizationSourceValue = PersonalizationSettings;

/**
 * Always loaded once the host feeds it (an all-default value renders nothing),
 * so clearing a field mid-epoch is an update — an UNAVAILABLE source would keep
 * its last admitted value.
 */
export function createPersonalizationContextSource(store: AmbientInputStore) {
  return defineContextSource<PersonalizationSourceValue>({
    key: MOKUN_PERSONALIZATION_KEY,
    deserialize: (json) => normalizePersonalization(json as Partial<PersonalizationSettings>),
    load: () => {
      const input = store.get().personalization;
      return input ? normalizePersonalization(input) : UNAVAILABLE;
    },
    renderBaseline: renderPersonalization,
    renderUpdate: (_previous, current) => {
      const block = renderPersonalization(current);
      return block
        ? `User preferences updated — the complete current set follows and supersedes any earlier copy:\n\n${block}`
        : "User preferences were cleared — ignore any earlier USER PREFERENCES block; Mokun's defaults apply.";
    }
  });
}
