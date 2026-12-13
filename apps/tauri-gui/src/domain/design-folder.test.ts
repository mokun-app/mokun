import { describe, expect, it } from "vitest";
import { readDesignFact } from "./design-catalog.js";
import { readDesignFolder, readDesignFolders } from "./design-folder.js";

describe("readDesignFolders", () => {
  it("keeps the fields the runtime serves and defaults the counts", () => {
    expect(
      readDesignFolders([
        {
          id: "f1",
          name: "Brand X",
          icon: "rocket-launch",
          color: "teal",
          pinned: true,
          createdAt: 10,
          updatedAt: 20,
          rootPath: "/data/Design Folders/brand-x-a1",
          designSystem: "editorial",
          importedDesignSystem: "Acme Brand",
          readOnlyPathCount: 2,
          documentCount: 1,
          unknownField: "dropped"
        },
        { id: "f2", name: "Autumn", createdAt: 5 }
      ])
    ).toEqual([
      {
        id: "f1",
        name: "Brand X",
        icon: "rocket-launch",
        color: "teal",
        pinned: true,
        createdAt: 10,
        updatedAt: 20,
        rootPath: "/data/Design Folders/brand-x-a1",
        designSystem: "editorial",
        importedDesignSystem: "Acme Brand",
        readOnlyPathCount: 2,
        documentCount: 1
      },
      {
        id: "f2",
        name: "Autumn",
        createdAt: 5,
        updatedAt: 5,
        readOnlyPathCount: 0,
        documentCount: 0
      }
    ]);
  });

  it("drops a malformed entry without hiding the others, and reads an absent list as none", () => {
    expect(
      readDesignFolders([null, { id: "", name: "x" }, { name: "no id" }, { id: "f" }])
    ).toEqual([]);
    expect(readDesignFolders([{ id: "ok", name: "Ok" }, 7]).map((folder) => folder.id)).toEqual([
      "ok"
    ]);
    expect(readDesignFolders(undefined)).toEqual([]);
    expect(readDesignFolder("nope")).toBeNull();
  });
});

describe("readDesignFact membership", () => {
  it("carries the folder, the own-system claim and the origin chat", () => {
    expect(
      readDesignFact({
        outputType: "website",
        folderId: "f1",
        ownDesignSystem: true,
        origin: { projectId: "p9", sessionId: "s1", title: "Landing", extra: 1 }
      })
    ).toEqual({
      outputType: "website",
      folderId: "f1",
      ownDesignSystem: true,
      origin: { projectId: "p9", sessionId: "s1", title: "Landing" }
    });
  });

  it("leaves them out when absent, false or malformed", () => {
    expect(
      readDesignFact({ outputType: "deck", ownDesignSystem: false, origin: { projectId: "p" } })
    ).toEqual({ outputType: "deck" });
  });
});
