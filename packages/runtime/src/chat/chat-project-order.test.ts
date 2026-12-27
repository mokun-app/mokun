import { rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  createChatProject,
  listChatProjectRecords,
  listChatProjects,
  reorderChatProjects,
  updateChatProject
} from "../projects/chat-project-admin.js";
import { rebuildChatProjectIndex, removeChatProjectFromIndex } from "./chat-project-index.js";

const dirs: string[] = [];

function tempConfig(): string {
  const dir = makeTempDirSync("mokun-project-order-");
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const listed = (configDir: string): string[] => listChatProjects(configDir).map((p) => p.id);

function world() {
  const configDir = tempConfig();
  const [a, b, c] = ["Alpha", "Beta", "Gamma"].map((name) =>
    createChatProject(configDir, { name })
  );
  return { configDir, a: a!.id, b: b!.id, c: c!.id };
}

describe("manual project order", () => {
  it("keeps the recency order until the user orders, then follows the named ids", () => {
    const { configDir, a, b, c } = world();
    const before = listed(configDir).filter((id) => [a, b, c].includes(id));
    expect(before).toEqual([c, b, a]);

    expect(reorderChatProjects(configDir, [a, c, b]).slice(0, 3)).toEqual([a, c, b]);
    expect(listed(configDir).filter((id) => [a, b, c].includes(id))).toEqual([a, c, b]);
    expect(listChatProjects(configDir).map((row) => row.order)).toEqual(
      listChatProjects(configDir).map((_row, index) => index)
    );
  });

  it("lists the full records in the same order, so a client reading them keeps a drag", () => {
    const { configDir, a, b, c } = world();
    updateChatProject(configDir, { id: b, pinned: true });
    reorderChatProjects(configDir, [a, c, b]);
    const records = listChatProjectRecords(configDir);
    expect(records.map((record) => record.id)).toEqual(listed(configDir));
    expect(records.map((record) => record.order)).toEqual(records.map((_record, index) => index));
    expect(records.map((r) => r.id).filter((id) => [a, b, c].includes(id))).toEqual([b, a, c]);
  });

  it("puts unnamed projects behind the named ones in their current order and ignores unknown ids", () => {
    const { configDir, a, b, c } = world();
    reorderChatProjects(configDir, ["missing", b, b]);
    expect(listed(configDir).filter((id) => [a, b, c].includes(id))).toEqual([b, c, a]);
  });

  it("keeps pinned projects a group on top, ordered inside the group", () => {
    const { configDir, a, b, c } = world();
    updateChatProject(configDir, { id: a, pinned: true });
    updateChatProject(configDir, { id: b, pinned: true });
    reorderChatProjects(configDir, [c, b, a]);
    const ids = listed(configDir).filter((id) => [a, b, c].includes(id));
    expect(ids).toEqual([b, a, c]);
  });

  it("leads a new project in its group and leaves archived and design projects out", () => {
    const { configDir, a, b, c } = world();
    const archived = createChatProject(configDir, { name: "Old" }).id;
    updateChatProject(configDir, { id: archived, archived: true });
    reorderChatProjects(configDir, [a, b, c]);
    const result = reorderChatProjects(configDir, [archived, c, a, b]);
    expect(result).not.toContain(archived);
    expect(result.slice(0, 3)).toEqual([c, a, b]);

    const fresh = createChatProject(configDir, { name: "Fresh" }).id;
    expect(listed(configDir).filter((id) => [a, b, c, fresh].includes(id))).toEqual([
      fresh,
      c,
      a,
      b
    ]);
  });

  it("survives an index rebuild and a delete", () => {
    const { configDir, a, b, c } = world();
    reorderChatProjects(configDir, [b, a, c]);
    rebuildChatProjectIndex(configDir);
    expect(listed(configDir).filter((id) => [a, b, c].includes(id))).toEqual([b, a, c]);
    removeChatProjectFromIndex(configDir, a);
    expect(listed(configDir).filter((id) => [b, c].includes(id))).toEqual([b, c]);
  });
});
