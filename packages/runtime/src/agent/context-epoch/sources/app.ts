import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";
import { APP_HELP_SKILL_ID } from "../../../app-help/app-help-skill.js";
import { RELEASE_VERSION } from "../../../release-version.js";

export const MOKUN_APP_KEY = "mokun/app";

export interface AppSourceValue {
  version: string;
  /** The computer the runtime runs on, as people name it. */
  platform: string;
  /** The `mokun-help` skill is in this chat's catalog, so the block may name it. */
  helpSkill: boolean;
}

const PLATFORM_NAMES: Readonly<Record<string, string>> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux"
};

/** `macOS` / `Windows` / `Linux`; another platform keeps Node's name. */
export function platformName(platform: NodeJS.Platform = process.platform): string {
  return PLATFORM_NAMES[platform] ?? platform;
}

export function loadAppSourceValue(
  catalog: ReadonlyArray<{ id?: string }> | null,
  platform: NodeJS.Platform = process.platform
): AppSourceValue {
  return {
    version: RELEASE_VERSION,
    platform: platformName(platform),
    helpSkill: catalog?.some((entry) => entry.id === APP_HELP_SKILL_ID) ?? false
  };
}

/**
 * The model knows nothing of Mokun from training, so without this block it
 * answers questions about the app from other apps' menus. Names the help skill
 * only while the catalog offers it.
 */
export function renderAppBlock(value: AppSourceValue): string {
  const head = `ABOUT THIS APP: This conversation runs in Mokun ${value.version} on ${value.platform}. Mokun is newer than your training data: what you know of other apps does not tell you its settings, menus or features.`;
  return value.helpSkill
    ? `${head} Before you answer a question about Mokun itself, load the ${APP_HELP_SKILL_ID} skill and answer from it.`
    : `${head} Do not guess a menu path or a setting of Mokun; say when you do not know.`;
}

export function createAppContextSource(store: AmbientInputStore) {
  return defineContextSource<AppSourceValue>({
    key: MOKUN_APP_KEY,
    load: () => loadAppSourceValue(store.get().skillCatalog),
    renderBaseline: renderAppBlock,
    renderUpdate: (_previous, current) =>
      `App facts updated — this replaces the earlier ABOUT THIS APP block:\n${renderAppBlock(current)}`
  });
}
