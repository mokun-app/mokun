import { IMPORT_APPS } from "../import/import-bundle.js";

type Input = Record<string, unknown>;

/** Longest pasted list taken in characters. @provenance cap */
const MAX_PASTE_CHARS = 2_000_000;
/** Most paths one import names (several zips of one export). @provenance cap */
const MAX_IMPORT_PATHS = 64;
/** Most memories one commit keeps. @provenance cap */
const MAX_COMMIT_MEMORIES = 5_000;
/** Most projects one commit takes. @provenance cap */
const MAX_COMMIT_PROJECTS = 500;

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function previewImport(method: string, input: Input): void {
  const paste = input.paste as Input | undefined;
  const paths = input.paths as unknown[] | undefined;
  if ((paste === undefined) === (paths === undefined)) {
    throw new Error(`${method} requires exactly one of paste or paths`);
  }
  if (paste) {
    if (!isString(paste.text) || paste.text.length > MAX_PASTE_CHARS) {
      throw new Error(
        `${method} paste.text must be a string of at most ${MAX_PASTE_CHARS} characters`
      );
    }
    if (paste.app !== undefined && !(IMPORT_APPS as readonly unknown[]).includes(paste.app)) {
      throw new Error(`${method} paste.app is not a known app`);
    }
    return;
  }
  if (
    !paths ||
    paths.length === 0 ||
    paths.length > MAX_IMPORT_PATHS ||
    !paths.every((path) => isString(path) && path.trim() !== "")
  ) {
    throw new Error(`${method} paths must be 1-${MAX_IMPORT_PATHS} non-empty strings`);
  }
}

function commitImport(method: string, input: Input): void {
  const memories = input.memories as unknown[];
  const projectIds = input.projectIds as unknown[];
  const entryOk = (entry: unknown): boolean => {
    const row = entry as Input | null;
    return !!row && isString(row.id) && isString(row.text);
  };
  if (memories.length > MAX_COMMIT_MEMORIES || !memories.every(entryOk)) {
    throw new Error(`${method} memories must be up to ${MAX_COMMIT_MEMORIES} {id, text} entries`);
  }
  if (projectIds.length > MAX_COMMIT_PROJECTS || !projectIds.every(isString)) {
    throw new Error(`${method} projectIds must be strings`);
  }
  const learn = input.learn as Input | undefined;
  if (learn !== undefined && !(isString(learn.provider) && isString(learn.model) && learn.model)) {
    throw new Error(`${method} learn needs a provider and a model`);
  }
}

export const IMPORT_PARAM_LIMITS: Readonly<Record<string, (method: string, input: Input) => void>> =
  {
    previewImport,
    commitImport
  };
