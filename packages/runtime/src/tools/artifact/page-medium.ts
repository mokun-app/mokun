import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CHAT_PROJECT_MANIFEST, chatProjectRootOf } from "../../workspace/chat-session-layout.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { readRecordedMedium } from "./artifact-manifest.js";
import { readRootAttributes } from "../../utils/html-root-attributes.js";
import { normalizeDesignProjectFact, type DesignProjectFact } from "./design-project.js";
import { isDesignOutputType, type DesignOutputType } from "../../contracts/design-output-type.js";

/** The runtime-visible mirror of a chat project (written by the CLI's project owner). */

/** The chat project root a workspace root belongs to, or null without a project manifest (code mode, a bare folder). */
export function chatProjectWithManifest(workspaceRoot: string): string | null {
  const root = chatProjectRootOf(workspaceRoot);
  return existsSync(path.join(root, CHAT_PROJECT_MANIFEST)) ? root : null;
}

/**
 * The design fact of the chat project a workspace root belongs to — a disk
 * fact (the project manifest), never read from chat text. Null outside a
 * design project, in code mode and when the manifest is unreadable.
 */
export function readDesignProjectFact(workspaceRoot: string): DesignProjectFact | null {
  const root = chatProjectWithManifest(workspaceRoot);
  if (!root) return null;
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(path.join(root, CHAT_PROJECT_MANIFEST), "utf8")
    );
    return isRecord(parsed) ? normalizeDesignProjectFact(parsed.design) : null;
  } catch (error) {
    noteSuppressedError("design-project-fact.parse", error, "probe");
    return null;
  }
}

/** The `<html>` attribute a page declares its medium with. */
export const PAGE_MEDIUM_ATTRIBUTE = "data-mokun-medium";

/** The medium a page's `<html data-mokun-medium>` names; an unknown value and `auto` declare nothing. */
function markedMedium(html: string): DesignOutputType | null {
  const value = readRootAttributes(html).get(PAGE_MEDIUM_ATTRIBUTE)?.trim();
  return isDesignOutputType(value) && value !== "auto" ? value : null;
}

/** What the page itself declares: the medium its manifest recorded (`recorded`), else its marker. */
export function declaredPageMedium(
  recorded: DesignOutputType | null,
  html: string
): DesignOutputType | null {
  return recorded ?? (html ? markedMedium(html) : null);
}

/**
 * The medium a page is judged as (a deck, a website, …), or null for a page
 * that declares none (an app page). The Design project's own output type
 * comes first; otherwise what the page declares. A Design project that left
 * the medium to the model (`auto`) still holds every page to design-page
 * treatment: it reads `auto` for a page that declares nothing.
 */
export function resolvePageMedium(
  fact: DesignProjectFact | null,
  declared: DesignOutputType | null
): DesignOutputType | null {
  if (fact && fact.outputType !== "auto") return fact.outputType;
  return declared ?? (fact ? "auto" : null);
}

/** {@link resolvePageMedium} for the page at `pageAbs` holding `html`, reading the project fact and the page's manifest. */
export function pageMedium(
  workspaceRoot: string,
  pageAbs: string,
  html: string
): DesignOutputType | null {
  return resolvePageMedium(
    readDesignProjectFact(workspaceRoot),
    declaredPageMedium(readRecordedMedium(pageAbs), html)
  );
}
