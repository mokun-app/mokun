import { afterEach, describe, expect, it } from "vitest";

import { DISPLAY_LOCALES } from "./presentation/display-locale.js";
import { renderNoticeText } from "./presentation/display-catalog/notices.js";
import { drainStorageEvents, recordStorageEvent } from "../utils/sqlite-file.js";
import { surfaceStorageEvents } from "./storage-notices.js";

afterEach(() => {
  drainStorageEvents();
});

describe("surfaceStorageEvents", () => {
  it("turns each queued event into one notice and drains the queue", () => {
    recordStorageEvent(
      {
        kind: "database_set_aside",
        database: "sessions.db",
        movedTo: "/a/sessions.db.corrupt-1",
        recovered: true
      },
      "/a/1"
    );
    recordStorageEvent(
      { kind: "database_newer", database: "memories.db", found: 9, supported: 1 },
      "/a/2"
    );
    recordStorageEvent(
      { kind: "database_migration_failed", database: "memories.db", error: "boom" },
      "/a/3"
    );
    const seen: Array<[string, unknown]> = [];
    const store = { applyNotice: (kind: string, args: unknown) => void seen.push([kind, args]) };

    surfaceStorageEvents(store as never);
    surfaceStorageEvents(store as never);

    expect(seen.map(([kind]) => kind)).toEqual([
      "database_set_aside",
      "database_newer",
      "database_migration_failed"
    ]);
    expect(seen[2]![1]).toEqual({ database: "memories.db", error: "boom" });
  });

  it("announces a file once however often it is reopened", () => {
    const event = {
      kind: "database_newer",
      database: "sessions.db",
      found: 9,
      supported: 3
    } as const;
    recordStorageEvent(event, "/b/sessions.db");
    recordStorageEvent(event, "/b/sessions.db");
    expect(drainStorageEvents()).toHaveLength(1);
  });
});

describe("storage notices in every display language", () => {
  it.each(DISPLAY_LOCALES)("%s names the file, where it went and what happens next", (locale) => {
    const aside = renderNoticeText(locale, "database_set_aside", {
      database: "sessions.db",
      movedTo: "/data/sessions.db.corrupt-7",
      recovered: false
    });
    expect(aside).toContain("sessions.db");
    expect(aside).toContain("/data/sessions.db.corrupt-7");
    const newer = renderNoticeText(locale, "database_newer", {
      database: "memories.db",
      found: 99,
      supported: 1
    });
    expect(newer).toContain("99");
    const failed = renderNoticeText(locale, "database_migration_failed", {
      database: "memories.db",
      error: "disk full",
      backup: "/data/memories.db.pre-migration"
    });
    expect(failed).toContain("disk full");
    expect(failed).toContain("/data/memories.db.pre-migration");
    expect(
      renderNoticeText(locale, "database_migration_failed", { database: "m.db", error: "e" })
    ).toBeTruthy();
    expect(renderNoticeText(locale, "database_newer", { database: "x" })).toBeUndefined();
  });
});
