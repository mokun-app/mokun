/**
 * The review's choices as `commitImport` params. Pure: what the user kept,
 * edited and removed goes in, exactly that comes out — the runtime applies
 * only what is sent.
 */

import type {
  ImportChatChoice,
  ImportCommitParams,
  ImportMemory,
  ImportPreview,
  ImportProfile,
  ImportStyle
} from "../../domain/import-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { languageName } from "./import-labels.js";

export type StyleKey =
  | "answerLength"
  | "answerTone"
  | "answerStructure"
  | "answerEmoji"
  | "answerLanguage";

export interface StyleChip {
  key: StyleKey;
  label: string;
}

const LENGTHS = ["brief", "balanced", "thorough"];
const TONES = ["playful", "warm", "neutral"];

/** One removable chip per answer-style field the source stated. */
export function styleChips(style: ImportStyle): StyleChip[] {
  const chips: StyleChip[] = [];
  if (style.answerLength && LENGTHS.includes(style.answerLength)) {
    chips.push({
      key: "answerLength",
      label: uiText(`personalization.length.${style.answerLength as "brief"}`)
    });
  }
  if (style.answerTone && TONES.includes(style.answerTone)) {
    chips.push({
      key: "answerTone",
      label: uiText(`personalization.tone.${style.answerTone as "warm"}`)
    });
  }
  if (style.answerStructure !== undefined) {
    chips.push({
      key: "answerStructure",
      label: uiText(
        style.answerStructure
          ? "importAssistants.review.chipStructureOn"
          : "importAssistants.review.chipStructureOff"
      )
    });
  }
  if (style.answerEmoji !== undefined) {
    chips.push({
      key: "answerEmoji",
      label: uiText(
        style.answerEmoji
          ? "importAssistants.review.chipEmojiOn"
          : "importAssistants.review.chipEmojiOff"
      )
    });
  }
  if (style.answerLanguage && style.answerLanguage !== "auto") {
    chips.push({
      key: "answerLanguage",
      label: uiText("importAssistants.review.chipLanguage", {
        language: languageName(style.answerLanguage)
      })
    });
  }
  return chips;
}

/** The style without the chips the user removed. */
export function keptStyle(style: ImportStyle, removed: ReadonlySet<StyleKey>): ImportStyle {
  const out: ImportStyle = {};
  for (const chip of styleChips(style)) {
    if (!removed.has(chip.key)) Object.assign(out, { [chip.key]: style[chip.key] });
  }
  return out;
}

export interface ReviewChoices {
  profile: ImportProfile;
  removedStyle: ReadonlySet<StyleKey>;
  kept: ReadonlySet<string>;
  edits: Readonly<Record<string, string>>;
  projectIds: readonly string[];
  chats: ImportChatChoice;
  /** Null when the question is not asked (memory is already on in general chats). */
  rememberGeneralChats: boolean | null;
  learn?: { provider: string; model: string } | undefined;
}

function trimmedProfile(profile: ImportProfile): ImportProfile {
  const out: ImportProfile = {};
  for (const key of ["preferredName", "aboutUser", "responseInstructions"] as const) {
    const value = profile[key]?.trim();
    if (value) out[key] = value;
  }
  return out;
}

/** The memories the user keeps, with their edits; a secret never goes, an emptied line neither. */
export function keptMemories(
  memories: readonly ImportMemory[],
  kept: ReadonlySet<string>,
  edits: Readonly<Record<string, string>>
): Array<{ id: string; text: string }> {
  return memories.flatMap((memory) => {
    if (memory.secret || !kept.has(memory.id)) return [];
    const text = (edits[memory.id] ?? memory.text).trim();
    return text ? [{ id: memory.id, text }] : [];
  });
}

export function buildCommit(preview: ImportPreview, choices: ReviewChoices): ImportCommitParams {
  const profile = trimmedProfile(choices.profile);
  const style = keptStyle(preview.style, choices.removedStyle);
  return {
    previewId: preview.previewId,
    ...(Object.keys(profile).length > 0 ? { profile } : {}),
    ...(Object.keys(style).length > 0 ? { style } : {}),
    memories: keptMemories(preview.memories, choices.kept, choices.edits),
    projectIds: [...choices.projectIds],
    chats: choices.chats,
    ...(choices.rememberGeneralChats === true ? { rememberGeneralChats: true } : {}),
    ...(choices.learn ? { learn: choices.learn } : {})
  };
}
