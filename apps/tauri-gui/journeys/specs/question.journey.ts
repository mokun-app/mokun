import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";
import { send } from "../fixtures/ui.js";

let world: World;

beforeAll(async () => {
  world = await startWorld({
    spaOrigin: inject("spaOrigin"),
    script: (request) =>
      request.afterTool
        ? { text: "Going with your picks." }
        : {
            toolCalls: [
              {
                name: "request_user_input",
                arguments: {
                  questions: [
                    {
                      id: "route",
                      kind: "choice",
                      question: "Which route?",
                      options: [
                        { id: "alpha", label: "Route Alpha", description: "fast" },
                        { id: "beta", label: "Route Beta", description: "safe" }
                      ]
                    },
                    {
                      id: "size",
                      kind: "choice",
                      question: "Which size?",
                      options: [
                        { id: "s", label: "Small" },
                        { id: "l", label: "Large" }
                      ]
                    }
                  ]
                }
              }
            ]
          }
  });
});
afterAll(async () => world?.stop());

describe("journey 2: the model asks a question", () => {
  it("closes the cards after the last answer and the run continues", async () => {
    const { page } = world;
    await send(page, "Plan something");
    await page.getByText("Question 1 of 2").waitFor({ timeout: 30_000 });
    await page.getByRole("button", { name: /Route Beta/ }).click();
    await page.getByText("Question 2 of 2").waitFor({ timeout: 10_000 });
    await page.getByRole("button", { name: /Large/ }).click();

    await page.getByText("Going with your picks.").first().waitFor({ timeout: 30_000 });
    await page.getByText(/Question \d of 2/).waitFor({ state: "detached", timeout: 10_000 });
    await expect(page.getByText("Mokun asks").count()).resolves.toBe(0);

    const resumed = world.stub.requests.find((r) => r.afterTool);
    expect(resumed?.lastToolResult).toContain("Route Beta");
    expect(resumed?.lastToolResult).toContain("Large");
  });
});
