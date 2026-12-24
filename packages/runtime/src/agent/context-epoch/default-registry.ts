import { AmbientInputStore } from "./ambient-inputs.js";
import { ContextSourceRegistry } from "./registry.js";
import { createChatFolderContextSource } from "./sources/chat-folder.js";
import { createDateContextSource } from "./sources/date.js";
import { createEmailDraftsContextSource } from "./sources/email-drafts.js";
import { createEnvContextSource } from "./sources/env.js";
import { createInstructionsContextSource } from "./sources/instructions.js";
import { createPersonalizationContextSource } from "./sources/personalization.js";
import { createSkillCatalogContextSource } from "./sources/skill-catalog.js";
import { createAppContextSource } from "./sources/app.js";
import { createFolderContextSource } from "./sources/folder.js";
import { createDesignSystemContextSource } from "./sources/design-system.js";

/**
 * Default ambient ContextSource set:
 * env + instructions + personalization + app (baseline) · skill-catalog + design-system (history)
 * · date + chat-folder + folder + email-drafts (chat).
 * The surface operating contract is part of the system prompt (`mode-reminder.ts`).
 * Loaded skill **bodies** are conversation content (`skills/skill-history.ts`), not a source.
 */
export function createDefaultContextSourceRegistry(
  store: AmbientInputStore = new AmbientInputStore()
): ContextSourceRegistry {
  return new ContextSourceRegistry()
    .register(createEnvContextSource(store))
    .register(createInstructionsContextSource(store))
    .register(createPersonalizationContextSource(store))
    .register(createAppContextSource(store))
    .register(createSkillCatalogContextSource(store))
    .register(createDateContextSource(store))
    .register(createChatFolderContextSource(store))
    .register(createFolderContextSource(store))
    .register(createEmailDraftsContextSource(store))
    .register(createDesignSystemContextSource(store));
}

export { AmbientInputStore };
