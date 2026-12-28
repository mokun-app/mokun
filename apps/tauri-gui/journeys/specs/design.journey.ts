import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";
import { send } from "../fixtures/ui.js";

const PAGE_REF = "artifacts/spring-landing/spring-landing.html";
const PAGE_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Spring Landing</title>
<style>body{font-family:sans-serif;margin:40px;min-height:900px} h1{font-size:32px}</style></head>
<body>
<h1 id="title">Spring Landing</h1>
<h2 id="line"><strong>New:</strong> Fresh offers for spring</h2>
<p id="copy">Plant something today.</p>
</body></html>`;

let world: World;

beforeAll(async () => {
  world = await startWorld({
    spaOrigin: inject("spaOrigin"),
    script: (request) =>
      request.afterTool
        ? { text: "The page is ready." }
        : {
            toolCalls: [
              {
                name: "artifact",
                arguments: {
                  action: "create",
                  path: PAGE_REF,
                  title: "Spring Landing",
                  content: PAGE_HTML
                }
              }
            ]
          }
  });
});
afterAll(async () => world?.stop());

/** Every copy of the page under the throw-away HOME. */
function pageCopies(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "spring-landing.html") found.push(full);
    }
  };
  walk(root);
  return found;
}

/** Requests that are a model turn; the chat's own title request runs on its own after a turn. */
const turns = () => world.stub.requests.filter((r) => !r.lastUser.startsWith("[SESSION TITLE"));

describe("journey 6: a chat page goes to Design (acceptance task 3)", () => {
  // The browser build shows no HTML preview ("Preview is available in the desktop app"), so the
  // page agent never runs here; these two need the packaged app (apps/tauri-gui/e2e) or the Mac.
  it.todo("makes the heading larger: Select, click it, Larger — written without a save step");
  it.todo("types into a line with inline markup and keeps the markup");

  it("opens the page in Design without starting a model turn", async () => {
    const { page } = world;
    await send(page, "Make a spring landing page");
    await page.getByText("The page is ready.").waitFor({ timeout: 30_000 });
    const asked = turns().length;
    const chatId = async (): Promise<string | undefined> => {
      const { sessions } = (await world.action("listSessions")) as {
        sessions: Array<{ id: string }>;
      };
      return sessions[0]?.id;
    };
    // The chat is listed once it is stored, a moment after its answer is on screen.
    await expect.poll(chatId, { timeout: 10_000 }).toBeDefined();
    const opened = (await world.action("openInDesign", {
      sessionId: await chatId(),
      ref: PAGE_REF
    })) as { success: boolean };
    expect(opened.success).toBe(true);
    // The design came over the wire, not from this window: read the lists again.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("radio", { name: /Design/ }).click();
    await page.getByText("Spring Landing").first().click();
    // The design's chat starts empty: nothing was sent on the user's behalf.
    await page.getByText("Start with context").waitFor({ timeout: 30_000 });
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(turns().length).toBe(asked);
    expect(pageCopies(world.home).length).toBeGreaterThanOrEqual(2);
  });
});
