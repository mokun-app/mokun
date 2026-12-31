import { UI_CATALOG_LOCALES, type UiCatalogLocale } from "../ui-locales.js";
import type { UiCatalog } from "./section.js";
import { subAgents } from "./sections/sub-agents.js";
import { settings } from "./sections/settings.js";
import { design } from "./sections/design.js";
import { designFolders } from "./sections/design-folders.js";
import { designMotion } from "./sections/design-motion.js";
import { designSteps } from "./sections/design-steps.js";
import { designRefine } from "./sections/design-refine.js";
import { designSlides } from "./sections/design-slides.js";
import { designNotes } from "./sections/design-notes.js";
import { designImport } from "./sections/design-import.js";
import { designTakeOver } from "./sections/design-take-over.js";
import { chat } from "./sections/chat.js";
import { composer } from "./sections/composer.js";
import { contextBreakdown } from "./sections/context-breakdown.js";
import { inspector } from "./sections/inspector.js";
import { editor } from "./sections/editor.js";
import { browser } from "./sections/browser.js";
import { skills } from "./sections/skills.js";
import { mcp } from "./sections/mcp.js";
import { mcpBundle } from "./sections/mcp-bundle.js";
import { nav } from "./sections/nav.js";
import { providers } from "./sections/providers.js";
import { providerPane } from "./sections/provider-pane.js";
import { localModels } from "./sections/local-models.js";
import { memory } from "./sections/memory.js";
import { projects } from "./sections/projects.js";
import { shell } from "./sections/shell.js";
import { shellSecurity } from "./sections/shell-security.js";
import { sessions } from "./sections/sessions.js";
import { chatTree } from "./sections/chat-tree.js";
import { projectHome } from "./sections/project-home.js";
import { interactions } from "./sections/interactions.js";
import { library } from "./sections/library.js";
import { agents } from "./sections/agents.js";
import { tray } from "./sections/tray.js";
import { secretStore } from "./sections/secret-store.js";
import { welcome } from "./sections/welcome.js";
import { docsync } from "./sections/docsync.js";
import { app } from "./sections/app.js";
import { onboarding } from "./sections/onboarding.js";
import { importAssistants } from "./sections/import-assistants.js";
import { personalization } from "./sections/personalization.js";
import { licenses } from "./sections/licenses.js";
import { diagnostics } from "./sections/diagnostics.js";
import { actions } from "./sections/actions.js";
import { archive } from "./sections/archive.js";
import { canvasCompare } from "./sections/canvas-compare.js";
import { talk } from "./sections/talk.js";
import { speech } from "./sections/speech.js";
import { restoredGrants } from "./sections/restored-grants.js";
import { changesReview } from "./sections/changes-review.js";
import { commitHistory } from "./sections/commit-history.js";
import { textSearch } from "./sections/text-search.js";
import { keptWorktrees } from "./sections/kept-worktrees.js";

export type { UiCatalog } from "./section.js";

/**
 * Every UI area's section (`sections/<area>.ts`), keyed by its top-level
 * catalog key. A new area adds one file and one row here.
 */
const SECTIONS = {
  settings,
  design,
  designFolders,
  designMotion,
  designSteps,
  designRefine,
  designSlides,
  designNotes,
  designImport,
  designTakeOver,
  chat,
  composer,
  contextBreakdown,
  inspector,
  editor,
  browser,
  skills,
  mcp,
  mcpBundle,
  nav,
  providers,
  providerPane,
  localModels,
  memory,
  projects,
  shell,
  shellSecurity,
  sessions,
  chatTree,
  projectHome,
  interactions,
  library,
  agents,
  tray,
  secretStore,
  welcome,
  docsync,
  app,
  subAgents,
  onboarding,
  importAssistants,
  personalization,
  licenses,
  diagnostics,
  actions,
  archive,
  canvasCompare,
  talk,
  speech,
  restoredGrants,
  keptWorktrees,
  changesReview,
  commitHistory,
  textSearch
} as const;

type Sections = typeof SECTIONS;

/** The English catalog's shape — the key type of `uiText`. */
export type BaseCatalog = { [K in keyof Sections]: Sections[K]["en"] };

function catalogFor(locale: UiCatalogLocale): UiCatalog {
  return Object.fromEntries(
    Object.entries(SECTIONS).map(([key, section]) => [key, section[locale]])
  );
}

export const UI_CATALOGS: Readonly<Record<UiCatalogLocale, UiCatalog>> = Object.fromEntries(
  UI_CATALOG_LOCALES.map((locale) => [locale, catalogFor(locale)])
) as Record<UiCatalogLocale, UiCatalog>;
