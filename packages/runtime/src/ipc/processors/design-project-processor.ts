import { designCatalogPreview } from "../../design/design-catalog-preview.js";
import { designProjectCover } from "../../projects/design-cover.js";
import { designFailure, refusalFailure, typedFailure } from "../../design/design-error.js";
import { readDesignPackCatalog } from "../../design/design-pack.js";
import { fetchDesignSource } from "../../design/design-sources.js";
import { prepareDesignSystemSetup } from "../../design/design-sources-setup.js";
import { ensureHarnessOwnedExclude } from "../../workspace/harness-owned-exclude.js";
import { handoffTargetProblem, writeDesignHandoff } from "../../projects/design-handoff.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_DESIGN_PROJECT_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

/**
 * The Design tab's project-level methods:
 * the pack + library catalog, covers, the design-system library, a new
 * design's brief files and "Save as". The owners live in `design/` and the
 * CLI's chat-project modules; this only routes. A failure is a typed result
 * (`designFailure`: stable `code`, `error` in the caller's UI language), never a throw.
 */

type Deps = IpcServerDeps;
type Params = Record<string, unknown>;

const record = (params: unknown): Params =>
  typeof params === "object" && params !== null ? (params as Params) : {};

/** A string param that is not blank, as sent. */
const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

/** A string param without surrounding blanks; undefined when blank. */
const trimmed = (value: unknown): string | undefined => text(value)?.trim();

async function prepareDesignHandoff(deps: Deps, params: Params) {
  const id = trimmed(params.id);
  const target = typeof params.target === "string" ? params.target : undefined;
  const root = id ? (deps.resolveChatProjectRootById?.(id) ?? null) : null;
  if (!id || !root) return designFailure("project_not_found");
  const targetProblem = handoffTargetProblem(target);
  if (targetProblem || !target) return designFailure(targetProblem ?? "choose_code_folder");
  const project = deps.getChatProject?.(id);
  const name =
    project && typeof (project as { name?: unknown }).name === "string"
      ? (project as { name: string }).name
      : id;
  try {
    const handoff = writeDesignHandoff({ projectRoot: root, projectName: name, target });
    if (!handoff) return designFailure("no_pages");
    // The hand-off lands in `.mokun/` before the folder's first code send, which is
    // where Mokun otherwise keeps its directories out of git.
    await ensureHarnessOwnedExclude(target);
    return { success: true, ...handoff };
  } catch (error) {
    return designFailure("handoff_failed", undefined, { detail: unknownErrorMessage(error) });
  }
}

async function importDesignSystem(deps: Deps, params: Params) {
  if (!deps.importDesignSystem) return designFailure("unavailable");
  const path = text(params.path);
  const locale = trimmed(params.locale);
  return path
    ? typedFailure(await deps.importDesignSystem({ path, ...(locale ? { locale } : {}) }))
    : designFailure("invalid_params");
}

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

async function prepareDesignSystemSetupAction(deps: Deps, params: Params) {
  if (!deps.configDir) return designFailure("unavailable");
  const blurb = text(params.blurb);
  const notes = text(params.notes);
  return typedFailure(
    await prepareDesignSystemSetup(
      {
        name: typeof params.name === "string" ? params.name : "",
        ...(blurb ? { blurb } : {}),
        ...(notes ? { notes } : {}),
        githubUrls: stringList(params.githubUrls),
        urls: stringList(params.urls),
        folders: stringList(params.folders),
        figFiles: stringList(params.figFiles),
        officeFiles: stringList(params.officeFiles),
        assetFiles: stringList(params.assetFiles)
      },
      { configDir: deps.configDir }
    )
  );
}

async function fetchDesignSourceAction(deps: Deps, params: Params) {
  if (!deps.configDir) return designFailure("unavailable");
  const url = text(params.url);
  if (!url) return designFailure("invalid_params");
  const fetched = await fetchDesignSource(url, { configDir: deps.configDir });
  return fetched.ok
    ? {
        success: true,
        path: fetched.source.path,
        url: fetched.source.url,
        ...(fetched.source.commit ? { commit: fetched.source.commit } : {}),
        ...(fetched.source.kind ? { kind: fetched.source.kind } : {})
      }
    : refusalFailure(fetched);
}

function getDesignSystemPreview(deps: Deps, params: Params) {
  const id = trimmed(params.id);
  const preview = id ? (deps.readDesignSystemPreview?.(id) ?? null) : null;
  return preview ? { success: true, preview } : designFailure("unknown_design_system");
}

function removeDesignSystem(deps: Deps, params: Params) {
  if (!deps.removeDesignSystem) return designFailure("unavailable");
  const id = trimmed(params.id);
  return id ? typedFailure(deps.removeDesignSystem({ id })) : designFailure("invalid_params");
}

function renameDesignSystem(deps: Deps, params: Params) {
  if (!deps.renameDesignSystem) return designFailure("unavailable");
  const id = trimmed(params.id);
  if (!id || typeof params.title !== "string") return designFailure("invalid_params");
  return typedFailure(deps.renameDesignSystem({ id, title: params.title }));
}

function addChatProjectBriefFile(deps: Deps, params: Params) {
  if (!deps.addChatProjectBriefFile) return designFailure("unavailable");
  const id = trimmed(params.id);
  if (!id) return designFailure("invalid_params");
  const { path, data, filename } = params;
  return typedFailure(
    deps.addChatProjectBriefFile({
      id,
      ...(typeof path === "string" && path ? { path } : {}),
      ...(typeof data === "string" && data ? { data } : {}),
      ...(typeof filename === "string" && filename ? { filename } : {})
    })
  );
}

function duplicateChatProject(deps: Deps, params: Params, broadcastSessionListUpdated: () => void) {
  if (!deps.duplicateChatProject) return designFailure("unavailable");
  const id = trimmed(params.id);
  if (!id) return designFailure("invalid_params");
  let project: unknown;
  try {
    project = deps.duplicateChatProject({ id });
  } catch (error) {
    noteSuppressedError("design-project-processor.duplicate", error, "best-effort");
    return designFailure("duplicate_failed");
  }
  broadcastSessionListUpdated();
  return project ? { success: true, project } : designFailure("project_not_found");
}

async function getDesignCatalogPreview(deps: Deps, params: Params) {
  const { kind, locale } = params;
  const id = trimmed(params.id);
  const system = trimmed(params.system);
  if ((kind !== "template" && kind !== "system") || !id) {
    return designFailure("invalid_params", { jpeg: null });
  }
  try {
    const jpeg = await designCatalogPreview(
      {
        kind,
        id,
        ...(trimmed(locale) ? { locale: trimmed(locale)! } : {}),
        ...(system ? { system } : {})
      },
      deps.configDir ? { configDir: deps.configDir } : {}
    );
    return { success: true, jpeg };
  } catch (error) {
    noteSuppressedError("design-project-processor.catalog-preview", error, "best-effort");
    return designFailure("render_failed", { jpeg: null });
  }
}

async function getDesignProjectCover(deps: Deps, params: Params) {
  const id = trimmed(params.id);
  if (!id) return designFailure("invalid_params", { cover: null });
  const root = deps.resolveChatProjectRootById?.(id) ?? null;
  try {
    return { cover: root ? await designProjectCover(root) : null };
  } catch (error) {
    noteSuppressedError("design-project-processor.cover", error, "best-effort");
    return designFailure("render_failed", { cover: null });
  }
}

interface ActionContext {
  deps: IpcServerDeps;
  broadcastSessionListUpdated: () => void;
}

const ACTIONS: Readonly<Record<string, (context: ActionContext, params: Params) => unknown>> = {
  prepareDesignHandoff: ({ deps }, params) => prepareDesignHandoff(deps, params),
  importDesignSystem: ({ deps }, params) => importDesignSystem(deps, params),
  prepareDesignSystemSetup: ({ deps }, params) => prepareDesignSystemSetupAction(deps, params),
  fetchDesignSource: ({ deps }, params) => fetchDesignSourceAction(deps, params),
  getDesignSystemPreview: ({ deps }, params) => getDesignSystemPreview(deps, params),
  removeDesignSystem: ({ deps }, params) => removeDesignSystem(deps, params),
  renameDesignSystem: ({ deps }, params) => renameDesignSystem(deps, params),
  addChatProjectBriefFile: ({ deps }, params) => addChatProjectBriefFile(deps, params),
  duplicateChatProject: ({ deps, broadcastSessionListUpdated }, params) =>
    duplicateChatProject(deps, params, broadcastSessionListUpdated),
  getDesignPack: ({ deps }) => deps.readDesignCatalog?.() ?? readDesignPackCatalog(),
  getDesignCatalogPreview: ({ deps }, params) => getDesignCatalogPreview(deps, params),
  getDesignProjectCover: ({ deps }, params) => getDesignProjectCover(deps, params)
};

export async function handleDesignProjectAction(
  context: ActionContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_DESIGN_PROJECT_METHODS.has(method as IpcMethod)) return { handled: false };
  const action = ACTIONS[method];
  if (!action) return { handled: false };
  return { handled: true, result: await action(context, record(params)) };
}
