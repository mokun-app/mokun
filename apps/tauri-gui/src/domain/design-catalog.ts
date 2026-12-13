/**
 * Wire readers for the Design tab: the
 * runtime's pack catalog (`getDesignPack`), a project's design fact, covers
 * (`getDesignProjectCover`) and the preview list (`listChatArtifactPreviews`).
 * Pure and tolerant — the runtime owns every rule; these only validate shape.
 */

import {
  lineageFactsField,
  lineageField,
  type ArtifactLineageFactsView,
  type ArtifactLineageView
} from "./artifact-lineage.js";
import { designUnitExports, readExports, type DesignExportFormat } from "./design-export.js";
import { readPageDrift, type DesignPageDrift } from "./design-drift.js";
import { isRecord } from "./is-record.js";

export type { DesignExportFormat } from "./design-export.js";

/**
 * An output type id as the runtime catalog serves it. No client list: a type
 * the runtime adds needs no client change, so ids are only shape-checked.
 */
export type DesignOutputType = string;

export interface DesignOutputTypeView {
  id: DesignOutputType;
  title: string;
  icon: string;
  /** One sentence on what the type makes (tile tooltip); absent from older runtimes. */
  description?: string;
}

export interface DesignTemplateView {
  id: string;
  outputType: DesignOutputType;
  title: string;
  description: string;
}

export interface DesignSystemView {
  id: string;
  title: string;
  category: string;
  summary: string;
  swatches: string[];
  /** The user imported it (runtime design-system library): removable, not part of the pack. */
  imported?: true;
}

export interface DesignPackView {
  available: boolean;
  outputTypes: DesignOutputTypeView[];
  /**
   * The type a new design starts with when the user picked none (runtime
   * `DEFAULT_DESIGN_OUTPUT_TYPE`); absent from older runtimes — then nothing
   * is preselected and the user picks.
   */
  defaultOutputType?: DesignOutputType;
  templates: DesignTemplateView[];
  designSystems: DesignSystemView[];
}

export interface DesignFactView {
  outputType: DesignOutputType;
  template?: string;
  designSystem?: string;
  /** Title of a design system the user imported (runtime `importDesignSystem`). */
  importedDesignSystem?: string;
  /** The design folder (UI: "Project") the design belongs to; absent = a loose design. */
  folderId?: string;
  /** The design picked its own system; absent = it inherits its folder's. The runtime stores only `true`. */
  ownDesignSystem?: true;
  /** The chat the design was opened from ("Open in Design"); a design started from a workspace has none here. */
  origin?: DesignOriginView;
}

export interface DesignOriginView {
  projectId: string;
  sessionId: string;
  title?: string;
}

/** A design system the user picked to import; the native grant carries the path. */
export interface PickedDesignSystem {
  grantId: string;
  name: string;
  directory: boolean;
}

export interface DesignCoverView {
  ref: string;
  sessionId: string;
  title?: string;
  modifiedAt: number;
  /** `data:` URL of the JPEG the runtime rendered. */
  imageUrl: string;
}

export interface DesignPreviewPage {
  /** The chat that wrote the page; `ref` is relative to its folder. */
  sessionId: string;
  ref: string;
  absolutePath: string;
  title?: string;
  modifiedAt: number;
  /**
   * The runtime offers this page for design work outside the Design tab: it
   * declares a design medium, or several runs revised it (`openInDesign` of
   * `listChatArtifactPreviews`; the runtime owns the rule).
   */
  openInDesign?: true;
  /**
   * The design medium the runtime judges the page as (`medium` of
   * `listChatArtifactPreviews`: the Design project's output type, else what the page declares); absent for a page that
   * declares none. The design review in the Canvas follows it.
   */
  medium?: string;
  /**
   * The design system changed after the page was made: the components it carries and the tokens it
   * reads that did (`ArtifactPreviewPage.drift`; report only — nothing is redone).
   */
  drift?: DesignPageDrift;
  /** Where the page was copied from and at which version (`ArtifactPreviewPage.lineage`); absent when it is no copy. */
  lineage?: ArtifactLineageView;
  /** Whether the copy's source changed or vanished, or its copies changed (`ArtifactPreviewPage.lineageFacts`). */
  lineageFacts?: ArtifactLineageFactsView;
}

/** One artifact folder of one chat; its pages are variants. */
export interface DesignPreviewUnit {
  sessionId: string;
  unit: string;
  modifiedAt: number;
  pages: DesignPreviewPage[];
  /**
   * The formats that make sense for this design (runtime decides from
   * structure — a deck exports to PowerPoint, an animation to video). Absent
   * from older runtimes: every still format (`design-export.ts`).
   */
  exports?: DesignExportFormat[];
  /** What the folder is (runtime `kind`): where the design opens (`design-open-view.ts`). Absent from older runtimes: a page. */
  kind?: DesignUnitKind;
}

export type DesignUnitKind = "deck" | "film" | "page";

const UNIT_KINDS: readonly unknown[] = ["deck", "film", "page"];

/**
 * When a design was last opened on any client (runtime `markChatProjectViewed`,
 * the record's `lastViewedAt`, epoch ms); undefined from an older runtime or
 * a design never opened.
 */
export function designLastViewedAt(project: Readonly<Record<string, unknown>>): number | undefined {
  const at = project.lastViewedAt;
  return typeof at === "number" && Number.isFinite(at) && at > 0 ? at : undefined;
}

/** Refs repeat across chats of one project; the chat makes a page unique. */
export const designPageId = (page: Pick<DesignPreviewPage, "sessionId" | "ref">): string =>
  `${page.sessionId}/${page.ref}`;

export const designUnitId = (unit: Pick<DesignPreviewUnit, "sessionId" | "unit">): string =>
  `${unit.sessionId}/${unit.unit}`;

/**
 * While following: the most recently written page of the shown chat, else of
 * the whole project. Otherwise the user's pick while it still exists (Swift
 * `DesignTabStore.nextSelection`).
 */
export function nextDesignSelection(
  units: readonly DesignPreviewUnit[],
  current: string | null,
  followNewest: boolean,
  chat: string | null
): string | null {
  const pages = units.flatMap((unit) => unit.pages);
  if (!followNewest && current && pages.some((page) => designPageId(page) === current)) {
    return current;
  }
  const own = pages.filter((page) => page.sessionId === chat);
  const pool = own.length > 0 ? own : pages;
  const newest = pool.reduce<DesignPreviewPage | null>(
    (best, page) => (!best || page.modifiedAt > best.modifiedAt ? page : best),
    null
  );
  return newest ? designPageId(newest) : null;
}

export const EMPTY_DESIGN_PACK: DesignPackView = {
  available: false,
  outputTypes: [],
  templates: [],
  designSystems: []
};

/** Shape only (the runtime's ids are snake_case words); which ids exist is the catalog's call. */
function isOutputType(value: unknown): value is DesignOutputType {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value);
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

export function readDesignPack(value: unknown): DesignPackView {
  if (!isRecord(value)) return EMPTY_DESIGN_PACK;
  const list = (key: string): unknown[] => (Array.isArray(value[key]) ? value[key] : []);
  const outputTypes = list("outputTypes").flatMap((entry) =>
    isRecord(entry) && isOutputType(entry.id)
      ? [
          {
            id: entry.id,
            title: str(entry.title) || entry.id,
            icon: str(entry.icon) || "palette",
            ...(str(entry.description) ? { description: str(entry.description) } : {})
          }
        ]
      : []
  );
  // Only a type the catalog serves can be the default.
  const defaultOutputType =
    isOutputType(value.defaultOutputType) &&
    outputTypes.some((type) => type.id === value.defaultOutputType)
      ? value.defaultOutputType
      : undefined;
  return {
    available: value.available === true,
    outputTypes,
    ...(defaultOutputType ? { defaultOutputType } : {}),
    templates: list("templates").flatMap((entry) =>
      isRecord(entry) && isOutputType(entry.outputType) && str(entry.id)
        ? [
            {
              id: str(entry.id),
              outputType: entry.outputType,
              title: str(entry.title) || str(entry.id),
              description: str(entry.description)
            }
          ]
        : []
    ),
    designSystems: list("designSystems").flatMap((entry) =>
      isRecord(entry) && str(entry.id)
        ? [
            {
              id: str(entry.id),
              title: str(entry.title) || str(entry.id),
              category: str(entry.category),
              summary: str(entry.summary),
              swatches: (Array.isArray(entry.swatches) ? entry.swatches : []).filter(
                (color): color is string =>
                  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
              ),
              ...(entry.imported === true ? { imported: true as const } : {})
            }
          ]
        : []
    )
  };
}

export function readDesignFact(value: unknown): DesignFactView | undefined {
  if (!isRecord(value) || !isOutputType(value.outputType)) return undefined;
  return {
    outputType: value.outputType,
    ...(str(value.template) ? { template: str(value.template) } : {}),
    ...(str(value.designSystem) ? { designSystem: str(value.designSystem) } : {}),
    ...(str(value.importedDesignSystem)
      ? { importedDesignSystem: str(value.importedDesignSystem) }
      : {}),
    ...(str(value.folderId) ? { folderId: str(value.folderId) } : {}),
    ...(value.ownDesignSystem === true ? { ownDesignSystem: true as const } : {}),
    ...(readDesignOrigin(value.origin) ? { origin: readDesignOrigin(value.origin)! } : {})
  };
}

function readDesignOrigin(value: unknown): DesignOriginView | undefined {
  if (!isRecord(value) || !str(value.projectId) || !str(value.sessionId)) return undefined;
  return {
    projectId: str(value.projectId),
    sessionId: str(value.sessionId),
    ...(str(value.title) ? { title: str(value.title) } : {})
  };
}

export function readDesignCover(value: unknown): DesignCoverView | null {
  const cover = isRecord(value) ? value.cover : null;
  if (!isRecord(cover) || !str(cover.jpegBase64) || !str(cover.ref)) return null;
  return {
    ref: str(cover.ref),
    sessionId: str(cover.sessionId),
    ...(str(cover.title) ? { title: str(cover.title) } : {}),
    modifiedAt: typeof cover.modifiedAt === "number" ? cover.modifiedAt : 0,
    imageUrl: `data:image/jpeg;base64,${str(cover.jpegBase64)}`
  };
}

export function readDesignPreviews(value: unknown): DesignPreviewUnit[] {
  const units = isRecord(value) && Array.isArray(value.units) ? value.units : [];
  return units.flatMap((unit) => {
    if (!isRecord(unit) || !str(unit.unit) || !Array.isArray(unit.pages)) return [];
    const sessionId = str(unit.sessionId);
    const pages = unit.pages.flatMap((page) =>
      isRecord(page) && str(page.ref) && str(page.absolutePath)
        ? [
            {
              sessionId,
              ref: str(page.ref),
              absolutePath: str(page.absolutePath),
              ...(str(page.title) ? { title: str(page.title) } : {}),
              modifiedAt: typeof page.modifiedAt === "number" ? page.modifiedAt : 0,
              ...(page.openInDesign === true ? { openInDesign: true as const } : {}),
              ...(str(page.medium) ? { medium: str(page.medium) } : {}),
              ...readPageDrift(page.drift),
              ...lineageField(page.lineage),
              ...lineageFactsField(page.lineageFacts)
            }
          ]
        : []
    );
    const exports = readExports(unit.exports);
    return pages.length > 0
      ? [
          {
            sessionId,
            unit: str(unit.unit),
            modifiedAt: typeof unit.modifiedAt === "number" ? unit.modifiedAt : 0,
            pages,
            ...(UNIT_KINDS.includes(unit.kind) ? { kind: unit.kind as DesignUnitKind } : {}),
            ...(exports ? { exports } : {})
          }
        ]
      : [];
  });
}

/**
 * The formats the runtime offers for the page `ref` of chat `sessionId`: its
 * unit's list (`designUnitExports`). Null when no unit holds the page (a
 * working-folder file, a listing that is still loading), so nothing is offered
 * that the runtime did not name.
 */
export function exportFormatsForPage(
  units: readonly DesignPreviewUnit[],
  sessionId: string,
  ref: string
): DesignExportFormat[] | null {
  const unit = units.find(
    (entry) => entry.sessionId === sessionId && entry.pages.some((page) => page.ref === ref)
  );
  return unit ? designUnitExports(unit) : null;
}

/** The listing names a design medium for page `ref` of chat `sessionId`: critique, improve and "make from this" apply. */
export function pageOffersDesignWork(
  units: readonly DesignPreviewUnit[],
  sessionId: string,
  ref: string
): boolean {
  return units.some(
    (unit) =>
      unit.sessionId === sessionId && unit.pages.some((page) => page.ref === ref && !!page.medium)
  );
}

/** A comment pin's element (runtime `DomCommentAnchor`). */
export interface DesignPinAnchor {
  selector: string;
  label: string;
  rect: { x: number; y: number; width: number; height: number };
  viewport: { width: number; height: number };
}

export interface DesignPin {
  id: string;
  anchor: DesignPinAnchor;
  text: string;
  author: "user" | "mokun";
  resolved: boolean;
  sentAt?: string;
  /** A pin placed on a motion page: the film time in seconds and the scene it falls in. */
  at?: number;
  scene?: string;
}

export interface DesignPins {
  revision: number;
  pins: DesignPin[];
  /** The open pins a "Send all" would carry; null when nothing is open. */
  send: { ids: string[] } | null;
}

export const EMPTY_DESIGN_PINS: DesignPins = { revision: 0, pins: [], send: null };

const num = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export function readDesignPinAnchor(value: unknown): DesignPinAnchor | null {
  if (!isRecord(value) || !str(value.selector)) return null;
  const rect = isRecord(value.rect) ? value.rect : {};
  const viewport = isRecord(value.viewport) ? value.viewport : {};
  return {
    selector: str(value.selector),
    label: str(value.label) || str(value.selector),
    rect: { x: num(rect.x), y: num(rect.y), width: num(rect.width), height: num(rect.height) },
    viewport: { width: num(viewport.width), height: num(viewport.height) }
  };
}

/** `listArtifactComments` / `updateArtifactComments` result. */
export function readDesignPins(value: unknown): DesignPins {
  if (!isRecord(value)) return EMPTY_DESIGN_PINS;
  const pins = (Array.isArray(value.comments) ? value.comments : []).flatMap((entry) => {
    if (!isRecord(entry) || !str(entry.id)) return [];
    const anchor = readDesignPinAnchor(entry.anchor);
    if (!anchor) return [];
    return [
      {
        id: str(entry.id),
        anchor,
        text: str(entry.text),
        author: entry.author === "mokun" ? ("mokun" as const) : ("user" as const),
        resolved: entry.resolved === true,
        ...(str(entry.sentAt) ? { sentAt: str(entry.sentAt) } : {}),
        ...(typeof entry.at === "number" && Number.isFinite(entry.at) && entry.at >= 0
          ? { at: entry.at, ...(str(entry.scene) ? { scene: str(entry.scene) } : {}) }
          : {})
      }
    ];
  });
  const send =
    isRecord(value.send) && Array.isArray(value.send.ids)
      ? { ids: value.send.ids.filter((id): id is string => typeof id === "string") }
      : null;
  return { revision: num(value.revision), pins, send };
}

/** What the picker previews of one design system (`getDesignSystemPreview`). */
export interface DesignSystemPreviewView {
  system: DesignSystemView;
  /** The system's `DESIGN.md`, as the agent reads it. */
  markdown: string;
}

export function readDesignSystemPreview(value: unknown): DesignSystemPreviewView | null {
  if (!isRecord(value) || value.success !== true || !isRecord(value.preview)) return null;
  const system = readDesignPack({ designSystems: [value.preview.system] }).designSystems[0];
  if (!system) return null;
  return {
    system,
    markdown: typeof value.preview.markdown === "string" ? value.preview.markdown : ""
  };
}

/** What names the system a design (or a design folder) uses: `designSystem` or `importedDesignSystem`. */
export type DesignSystemChoice = Partial<DesignFactView>;

/** A pack system is named by id; a library system the project copied is named by its title. */
export function isCurrentDesignSystem(
  system: DesignSystemView,
  design: DesignSystemChoice | undefined
): boolean {
  if (!design) return false;
  if (design.designSystem) return system.id === design.designSystem;
  return system.imported === true && system.title === design.importedDesignSystem;
}

/** True when every word of the query occurs in the text, case- and accent-folded; an empty query matches. */
export function matchesQueryWords(text: string, query: string): boolean {
  const words = query.split(/\s+/u).filter(Boolean);
  if (words.length === 0) return true;
  const fold = (value: string): string =>
    value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const haystack = fold(text);
  return words.every((word) => haystack.includes(fold(word)));
}

/** The picker's filter: title, summary or category contains every word, case- and accent-folded. */
export function matchingDesignSystems(
  systems: DesignSystemView[],
  query: string
): DesignSystemView[] {
  return systems.filter((system) =>
    matchesQueryWords(`${system.title} ${system.summary} ${system.category}`, query)
  );
}

/** The Templates tab's filter: title or description contains every word. */
export function matchingDesignTemplates(
  templates: DesignTemplateView[],
  query: string
): DesignTemplateView[] {
  return templates.filter((template) =>
    matchesQueryWords(`${template.title} ${template.description}`, query)
  );
}

/** The design systems list is long enough to need a search (Swift: more than 6). */
export const DESIGN_SEARCH_FROM = 7;

/** A catalog preview (`getDesignCatalogPreview`): the JPEG as a `data:` URL, null without one. */
export function readDesignCatalogPreview(value: unknown): string | null {
  if (!isRecord(value) || value.success !== true) return null;
  const jpeg = str(value.jpeg);
  return jpeg ? `data:image/jpeg;base64,${jpeg}` : null;
}
