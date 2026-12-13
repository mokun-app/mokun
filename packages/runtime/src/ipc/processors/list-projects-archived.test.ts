import { describe, expect, it } from "vitest";

import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleListProjects } from "./session-project-handlers.js";
import type { SessionProcessorContext } from "./session-processor-types.js";

const rows = [
  { id: "a", name: "A", workspaceRoot: "/p/a" },
  { id: "b", name: "B", workspaceRoot: "/p/b", archived: true as const }
];
const records = [
  { id: "a", archivedAt: null },
  { id: "b", archivedAt: 5 }
];
const context = {
  deps: {
    listProjects: () => rows,
    listChatProjectRecords: () => records
  } as unknown as IpcServerDeps
} as unknown as SessionProcessorContext;

describe("listProjects with archived projects", () => {
  it("leaves them out, rows and records alike, unless the call asks", () => {
    const plain = handleListProjects(context, { detail: true }) as {
      projects: Array<{ id: string }>;
      records: Array<{ id: string }>;
    };
    expect(plain.projects.map((row) => row.id)).toEqual(["a"]);
    expect(plain.records.map((row) => row.id)).toEqual(["a"]);

    const all = handleListProjects(context, {
      detail: true,
      includeArchivedProjects: true
    }) as typeof plain;
    expect(all.projects.map((row) => row.id)).toEqual(["a", "b"]);
    expect(all.records.map((row) => row.id)).toEqual(["a", "b"]);
  });
});
