import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { Locator } from "playwright";
import { startWorld, type World } from "../fixtures/world.js";
import { send } from "../fixtures/ui.js";

const LINES = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1} of the long answer.`);
const ANSWER = [
  ...LINES.slice(0, 15),
  "| Item | Amount |\n|---|---:|\n| Rent | 900 |\n| Power | 60 |\n| Water | 35 |",
  "```ts\nexport const total = 900 + 60 + 35;\nexport const label = `Total: ${total}`;\n```",
  ...LINES.slice(15),
  "Last line of the long answer."
].join("\n\n");

let world: World;

beforeAll(async () => {
  world = await startWorld({ spaOrigin: inject("spaOrigin"), script: () => ({ text: ANSWER }) });
});
afterAll(async () => world?.stop());

const transcript = (world: World) => world.page.locator("[aria-label='Transcript']");
const scrollTop = (world: World) => transcript(world).evaluate((el) => el.scrollTop);

/** Put `target` mid-pane, wheel up over it, and report how far the transcript moved. */
async function wheelOver(world: World, target: Locator): Promise<number> {
  await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await target.boundingBox();
  if (!box) throw new Error("target has no box");
  await world.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const before = await scrollTop(world);
  await world.page.mouse.wheel(0, -120);
  await expect.poll(() => scrollTop(world), { timeout: 3_000 }).not.toBe(before);
  return before - (await scrollTop(world));
}

describe("journey 7: the transcript scrolls wherever the pointer is", () => {
  it("scrolls with the wheel over prose, a table and a code block", async () => {
    await send(world.page, "Write a long answer");
    await world.page
      .getByText("Last line of the long answer.")
      .first()
      .waitFor({ timeout: 30_000 });
    const pane = transcript(world);
    expect(
      await wheelOver(world, pane.getByText("Paragraph 20 of the long answer."))
    ).toBeGreaterThan(0);
    expect(await wheelOver(world, pane.locator("[role=table]").first())).toBeGreaterThan(0);
    expect(await wheelOver(world, pane.locator("pre").first())).toBeGreaterThan(0);
  });
});
