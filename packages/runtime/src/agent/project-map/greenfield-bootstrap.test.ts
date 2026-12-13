import { mkdir, writeFile } from "node:fs/promises";
import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ensureProjectMap } from "./project-map-bootstrap.js";
import { findEntryByPath } from "./project-map-store.js";
import { PROJECT_MAP_JSON_REL } from "./types.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("greenfield project map bootstrap", () => {
  it("does not create a map file on empty occupancy for ambiguous briefs", async () => {
    const root = await makeTempDir("mokun-greenfield-map-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });

    const { map, created } = await ensureProjectMap(root, {
      servingClass: "local_fragile"
    });
    expect(created).toBe(false);
    expect(map).toBeNull();
    await expect(access(path.join(root, PROJECT_MAP_JSON_REL), constants.F_OK)).rejects.toThrow();
  });

  it("syncs existing nextjs files from disk without planned layout fiction", async () => {
    const root = await makeTempDir("mokun-greenfield-map-");
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { next: "15.0.0" } }),
      "utf8"
    );
    await mkdir(path.join(root, "src/app"), { recursive: true });
    await writeFile(
      path.join(root, "src/app/page.tsx"),
      "export default function Page() {}",
      "utf8"
    );
    await mkdir(path.join(root, "prisma"), { recursive: true });
    await writeFile(
      path.join(root, "prisma/schema.prisma"),
      "model User { id String @id }",
      "utf8"
    );

    const { map, created } = await ensureProjectMap(root, {
      servingClass: "local_fragile"
    });
    expect(created).toBe(true);
    expect(map?.stack).toBe("nextjs-app-router");
    expect(findEntryByPath(map!, "package.json")?.status).toBe("exists");
    expect(findEntryByPath(map!, "src/app/page.tsx")?.status).toBe("exists");
    expect(findEntryByPath(map!, "prisma/schema.prisma")?.status).toBe("exists");
    expect(map!.entries.every((e) => e.status === "exists")).toBe(true);
    expect(map!.entries.some((e) => e.path === "Node.js")).toBe(false);
  });
});
