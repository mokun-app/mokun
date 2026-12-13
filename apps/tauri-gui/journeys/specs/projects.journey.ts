import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";

const NAMES = ["Orchard notes", "Harbor timetable", "Kiln glazes"];
let world: World;

const projectRow = (name: string) =>
  world.page.getByRole("button", { name: new RegExp(`^${name},`) });

/** The tree's project names in the order the runtime lists them. */
async function storedOrder(): Promise<string[]> {
  const result = (await world.action("listProjects")) as { projects?: { name: string }[] };
  return (result.projects ?? [])
    .map((project) => project.name)
    .filter((name) => NAMES.includes(name));
}

/** Press `from`, travel to the lower half of `onto` and release there, as a hand does: in steps. */
async function dragBelow(from: string, onto: string): Promise<void> {
  const start = await projectRow(from).boundingBox();
  const end = await projectRow(onto).boundingBox();
  if (!start || !end) throw new Error("a project row is not on screen");
  await world.page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await world.page.mouse.down();
  await world.page.mouse.move(end.x + end.width / 2, end.y + end.height - 3, { steps: 12 });
}

beforeAll(async () => {
  world = await startWorld({ spaOrigin: inject("spaOrigin"), script: () => ({ text: "ok" }) });
  for (const name of NAMES) await world.action("createChatProject", { name });
  await world.page.reload({ waitUntil: "domcontentloaded" });
  await projectRow(NAMES[0]!).waitFor({ timeout: 30_000 });
});
afterAll(async () => world?.stop());

describe("journey 8: reorder projects in the sidebar", () => {
  it("places a dragged project below the one it is released on, and the runtime keeps the order", async () => {
    const [first, , last] = await storedOrder();
    await dragBelow(first!, last!);
    await world.page.locator("[data-insertion='after']").waitFor({ timeout: 5_000 });
    await world.page.mouse.up();
    await expect.poll(async () => (await storedOrder()).at(-1), { timeout: 10_000 }).toBe(first);
    expect(await world.page.locator("[data-insertion]").count()).toBe(0);
  });

  it("drags again right away: the second drag is not lost", async () => {
    const [first, , last] = await storedOrder();
    await dragBelow(first!, last!);
    await world.page.mouse.up();
    await expect.poll(async () => (await storedOrder()).at(-1), { timeout: 10_000 }).toBe(first);
  });
});
