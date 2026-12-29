import { describe, expect, it } from "vitest";
import {
  AmbientInputStore,
  MOKUN_DATE_KEY,
  createContextEpochController,
  createDefaultContextSourceRegistry,
  formatDateDisplay,
  loadDateSourceValue,
  valuesEqual
} from "../index.js";
import { createDateContextSource } from "./date.js";
import { noticeTraitsOf } from "../../../utils/control-notice-heads.js";
import { loadAppSourceValue, renderAppBlock } from "./app.js";

describe("Phase 3 ambient sources (env/date)", () => {
  it("the baseline names no project; workspace facts and date admit as this chat's own notice", async () => {
    const store = new AmbientInputStore();
    const day = new Date("2026-08-07T15:00:00Z");
    store.set({
      now: () => day,
      env: {
        workspaceSummary: "root: /tmp\nproject: demo",
        cwd: "/tmp",
        surface: "code"
      }
    });
    const controller = createContextEpochController(
      createDefaultContextSourceRegistry(store),
      () => "e1"
    );
    const notices: string[] = [];
    await controller.ensureInitialized();
    expect(controller.getBaseline()).toBe(renderAppBlock(loadAppSourceValue(null)));

    await controller.admitAtBoundary({
      addSystemNoticeOnce(content) {
        notices.push(content);
        return true;
      }
    });
    const own = notices.at(-1)!;
    expect(own.startsWith("[WORKSPACE FACTS]\nroot: /tmp\nproject: demo\n\n[CURRENT DATE]")).toBe(
      true
    );
    // Ends the leading system run, so the tools behind it stay the same in every chat.
    expect(noticeTraitsOf(own)?.perChat).toBe(true);
    expect(controller.getSnapshot().values[MOKUN_DATE_KEY]).toMatchObject({
      calendarDate: loadDateSourceValue(day).calendarDate
    });
  });

  it("carries no mode source — the surface contract lives in the system prompt", () => {
    expect(createDefaultContextSourceRegistry(new AmbientInputStore()).keys()).not.toContain(
      "mokun/mode"
    );
  });

  it("an unchanged day does not spam notices across admits", async () => {
    const store = new AmbientInputStore();
    store.set({
      now: () => new Date("2026-08-07T12:00:00Z"),
      env: {
        workspaceSummary: "s",
        cwd: "/x",
        surface: "chat"
      }
    });
    const controller = createContextEpochController(
      createDefaultContextSourceRegistry(store),
      () => "e1"
    );
    const notices: string[] = [];
    const sink = {
      addSystemNoticeOnce(content: string) {
        notices.push(content);
        return true;
      }
    };
    await controller.admitAtBoundary(sink);
    const firstCount = notices.length;
    await controller.admitAtBoundary(sink);
    expect(notices.length).toBe(firstCount);
  });

  it("dates the conversation by UTC offset, never by a zone name that reads as a region", () => {
    const day = new Date("2026-10-09T10:00:00Z");
    expect(formatDateDisplay(day, "Europe/Berlin")).toBe("Friday, October 9, 2026 (UTC+02:00).");
    expect(formatDateDisplay(day, "America/New_York")).toBe("Friday, October 9, 2026 (UTC-04:00).");
    expect(formatDateDisplay(day, "Asia/Kolkata")).toBe("Friday, October 9, 2026 (UTC+05:30).");
    expect(formatDateDisplay(day, "UTC")).toBe("Friday, October 9, 2026 (UTC).");
    expect(formatDateDisplay(day, "Europe/Berlin")).not.toContain("Berlin");
  });

  it("treats a stored date with an older display as the same day", () => {
    const source = createDateContextSource(new AmbientInputStore());
    const current = {
      calendarDate: "2026-10-09",
      timeZone: "Europe/Berlin",
      display: "Friday, October 9, 2026 (UTC+02:00)."
    };
    const stored = { ...current, display: "Friday, October 9, 2026 (Europe/Berlin)." };
    expect(valuesEqual(source, stored, current)).toBe(true);
    expect(valuesEqual(source, stored, { ...current, calendarDate: "2026-10-10" })).toBe(false);
  });

  it("instructions land in the baseline; version bump notices without baseline rewrite", async () => {
    const store = new AmbientInputStore();
    store.set({
      now: () => new Date("2026-08-07T12:00:00Z"),
      env: { workspaceSummary: "s", cwd: "/x", surface: "code" },
      instructions: {
        version: "v1",
        content: "PROJECT INSTRUCTIONS\n\nAlways use tabs."
      }
    });
    const controller = createContextEpochController(
      createDefaultContextSourceRegistry(store),
      () => "e1"
    );
    const notices: string[] = [];
    const sink = {
      addSystemNoticeOnce(content: string) {
        notices.push(content);
        return true;
      }
    };
    await controller.admitAtBoundary(sink);
    const baseline = controller.getBaseline();
    expect(notices.some((n) => n.startsWith("[WORKSPACE FACTS]\ns"))).toBe(true);
    expect(baseline).toContain("Always use tabs.");

    store.set({
      instructions: {
        version: "v2",
        content: "PROJECT INSTRUCTIONS\n\nAlways use spaces."
      }
    });
    await controller.admitAtBoundary(sink);
    expect(controller.getBaseline()).toBe(baseline);
    expect(notices.some((n) => n.includes("Always use spaces."))).toBe(true);
  });
});

describe("env update notice (delta, not a re-served block)", () => {
  const doc = Array.from({ length: 40 }, (_, i) => `document excerpt line ${i}`).join("\n");
  const base = { cwd: "/x", surface: "chat" as const };

  it("sends only the changed lines when the delta is small", async () => {
    const { renderEnvUpdate } = await import("./env.js");
    const notice = renderEnvUpdate(
      { ...base, workspaceSummary: `artifacts: a\n${doc}` },
      { ...base, workspaceSummary: `artifacts: a, b\n${doc}` }
    );
    expect(notice).toContain("apply this delta");
    expect(notice).toContain("- artifacts: a");
    expect(notice).toContain("+ artifacts: a, b");
    expect(notice).not.toContain("document excerpt line 7");
  });

  it("re-serves the whole block on a surface switch or a near-total rewrite", async () => {
    const { renderEnvUpdate } = await import("./env.js");
    expect(
      renderEnvUpdate(
        { ...base, workspaceSummary: doc },
        { cwd: "/x", surface: "code", workspaceSummary: doc }
      )
    ).toContain("supersedes any earlier copy");
    expect(
      renderEnvUpdate({ ...base, workspaceSummary: "a\nb" }, { ...base, workspaceSummary: "c\nd" })
    ).toContain("supersedes any earlier copy");
  });
});
