import { UNAVAILABLE } from "../types.js";
import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";

export const MOKUN_INSTRUCTIONS_KEY = "mokun/instructions";

export interface InstructionsSourceValue {
  version: string;
  content: string;
}

export function createInstructionsContextSource(store: AmbientInputStore) {
  return defineContextSource<InstructionsSourceValue>({
    key: MOKUN_INSTRUCTIONS_KEY,
    serialize: (value) => ({ version: value.version, content: value.content }),
    deserialize: (json) => json as InstructionsSourceValue,
    equal: (a, b) => a.version === b.version,
    load: () => {
      const instructions = store.get().instructions;
      if (!instructions?.content.trim()) return UNAVAILABLE;
      return instructions;
    },
    renderBaseline: (value) => value.content.trim(),
    renderUpdate: (_previous, current) =>
      `Project instructions updated — the complete current set follows and supersedes any earlier copy:\n\n${current.content.trim()}`
  });
}
