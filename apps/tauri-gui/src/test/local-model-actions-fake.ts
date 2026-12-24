/** Scripted local model calls for view tests; every one can be watched. */

import { vi } from "vitest";
import type { LocalModelActions } from "../features/local-models/local-model-actions.js";
import { emptyLibrary, makers, repository, searchRows, setupOf } from "./fixtures/local-models.js";

export function fakeLocalModelActions(patch: Partial<LocalModelActions> = {}): LocalModelActions {
  return {
    library: vi.fn(async () => emptyLibrary),
    suggest: vi.fn(async () => undefined),
    search: vi.fn(async () => searchRows),
    makers: vi.fn(async () => makers),
    versions: vi.fn(async () => repository),
    download: vi.fn(async () => undefined),
    changeDownload: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    unload: vi.fn(async () => undefined),
    clearSaved: vi.fn(async () => undefined),
    changeHubAccount: vi.fn(async () => undefined),
    log: vi.fn(async () => ""),
    setup: vi.fn(async (_id, choices, downloadBytes) => setupOf(choices, downloadBytes)),
    customize: vi.fn(async () => undefined),
    pickFolder: vi.fn(async () => null),
    takeFolder: vi.fn(async () => undefined),
    useFolder: vi.fn(async () => undefined),
    openFolder: vi.fn(async () => undefined),
    showFile: vi.fn(async () => undefined),
    pickEngineFile: vi.fn(async () => null),
    openPage: vi.fn(async () => undefined),
    ...patch
  };
}
