import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { LineageSource } from "../tools/artifact/artifact-lineage.js";
import { CHAT_ARTIFACTS_DIR, chatSessionRoot } from "../workspace/chat-session-layout.js";
import { MAX_DOCUMENT_SOURCE_BYTES } from "../tools/document/source-admission.js";
import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import type { ChatPageSeed } from "./design-chat-seed.js";
import { DesignRefusalError, refuse } from "../design/design-error.js";
import { deckFromPresentation, type DeckFromPresentation } from "../design/design-office-deck.js";
import { designPackSkillDir } from "../design/design-pack.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { isMacroEnabled, titleOf } from "../design/design-system-office.js";
import { safeFolderName, writeUnitLineage } from "../chat/design-unit-copy.js";

/**
 * "Open in Design" for a PowerPoint file (`.pptx`) of a chat or a code
 * workspace: the presentation becomes a deck page (`design-office-deck.ts`) in
 * the design's first chat, `artifacts/<name>/<name>.html` with its pictures in
 * `media/`, and the file's lineage is recorded like any other copy. The file is
 * only read.
 */

const PRESENTATION = /\.pptx$/i;
const STAGE_FILE = "deck-stage.html";

/** Whether `ref` names a PowerPoint file the way Open in Design takes one. */
export const isPresentationRef = (ref: string): boolean => PRESENTATION.test(ref);

/** The deck stage the pack stages with the deck skill: the opening of a deck page. */
function deckStage(packDir: string | null): string {
  const skill = designPackSkillDir("deck", packDir);
  const file = skill ? path.join(skill, "references", STAGE_FILE) : null;
  if (!file || !existsSync(file)) throw new Error("the design pack's deck stage is not staged");
  return readFileSync(file, "utf8");
}

const notOpened = (error: unknown): DesignRefusalError =>
  error instanceof DesignRefusalError
    ? error
    : new DesignRefusalError(
        refuse("presentation_not_opened", { detail: unknownErrorMessage(error) })
      );

/** The deck of the file, and the title the package names (else the file's name). */
function readDeck(
  file: string,
  packDir: string | null
): { deck: DeckFromPresentation; title: string } {
  if (statSync(file).size > MAX_DOCUMENT_SOURCE_BYTES) throw new Error("the file is too large");
  const pkg = OoxmlPackage.openBytes(new Uint8Array(readFileSync(file)));
  if (!pkg.has("ppt/presentation.xml")) throw new Error("the file holds no presentation");
  if (isMacroEnabled(pkg)) throw new DesignRefusalError(refuse("import_unsupported"));
  const title = titleOf(pkg, path.basename(file));
  return { deck: deckFromPresentation(pkg, { stage: deckStage(packDir), title }), title };
}

/**
 * Write the deck of the presentation `file` into chat `designSessionId` of the
 * design at `designRoot`. `source` is what the lineage records and `unit` the
 * path inside `sourceRoot` its version is read from. Throws a
 * `DesignRefusalError` when the file is no presentation Mokun can convert (a
 * macro-enabled one included).
 */
export function seedDesignFromPresentation(input: {
  file: string;
  source: Omit<LineageSource, "title">;
  sourceRoot: string;
  unit: string;
  designProjectId: string;
  designRoot: string;
  designSessionId: string;
  /** The staged pack; default: the one the runtime resolves. */
  packDir?: string | null;
}): ChatPageSeed {
  let read: ReturnType<typeof readDeck>;
  try {
    read = readDeck(
      input.file,
      input.packDir === undefined ? resolveDesignPackDir() : input.packDir
    );
  } catch (error) {
    throw notOpened(error);
  }
  const folder = safeFolderName(path.basename(input.file).replace(PRESENTATION, ""));
  const dest = path.join(
    chatSessionRoot(input.designRoot, input.designSessionId),
    CHAT_ARTIFACTS_DIR,
    folder
  );
  mkdirSync(dest, { recursive: true });
  for (const [rel, bytes] of read.deck.media) {
    mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true });
    writeFileSync(path.join(dest, rel), bytes);
  }
  writeFileSync(path.join(dest, `${folder}.html`), read.deck.html);
  const source: LineageSource = { ...input.source, title: read.title };
  writeUnitLineage(input.sourceRoot, input.unit, dest, {
    source,
    target: {
      kind: "design",
      projectId: input.designProjectId,
      sessionId: input.designSessionId,
      ref: `${CHAT_ARTIFACTS_DIR}/${folder}`
    }
  });
  return {
    title: read.title,
    source,
    ref: `${CHAT_ARTIFACTS_DIR}/${folder}/${folder}.html`,
    outputType: "deck"
  };
}
