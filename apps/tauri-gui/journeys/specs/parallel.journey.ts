import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";
import { runningBadges, sessionRows, startChat } from "../fixtures/ui.js";

let world: World;

/** Both chats call a tool, then answer; the provider holds each turn open so the runs overlap. */
function script(request: { lastUser: string; afterTool: boolean }) {
  const mine = request.lastUser.includes("alpha")
    ? "alpha"
    : request.lastUser.includes("beta")
      ? "beta"
      : null;
  if (!mine) return { text: "Chat" };
  if (request.afterTool)
    return { text: `${mine} finished`, delayMs: mine === "alpha" ? 3_000 : 6_000 };
  return {
    toolCalls: [{ name: "session", arguments: { action: "list" } }],
    delayMs: mine === "alpha" ? 4_000 : 7_000
  };
}

beforeAll(async () => {
  world = await startWorld({ spaOrigin: inject("spaOrigin"), script });
});
afterAll(async () => world?.stop());

const labels = (world: World) =>
  sessionRows(world.page).evaluateAll((rows) => rows.map((row) => (row.textContent ?? "").trim()));

describe("journey 5: two sessions run in parallel", () => {
  it("shows the working dot on both and keeps the sidebar order while tool calls finish", async () => {
    const { page } = world;
    await startChat(page, "alpha task");
    await startChat(page, "beta task");

    await expect.poll(() => runningBadges(page).count(), { timeout: 20_000 }).toBe(2);

    const seen: string[][] = [];
    const deadline = Date.now() + 40_000;
    while (Date.now() < deadline) {
      seen.push(await labels(world));
      if ((await runningBadges(page).count()) === 0 && seen.length > 5) break;
      await page.waitForTimeout(250);
    }
    const rowsPerSample = seen.map((rows) => rows.length);
    expect(Math.min(...rowsPerSample)).toBe(2);
    // Titles may be filled in mid-run; the order of two titled rows must not flip.
    const first = seen.find((rows) => rows.every((row) => !/^Untitled/i.test(row)));
    expect(first, "both rows got a title during the run").toBeDefined();
    if (first) {
      for (const rows of seen) {
        if (rows.length === first.length && [...rows].sort().join() === [...first].sort().join()) {
          expect(rows).toEqual(first);
        }
      }
    }
  });
});
