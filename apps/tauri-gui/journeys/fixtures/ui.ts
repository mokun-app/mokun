/** Selectors shared by the journeys: what the user sees, by role and label. */

import type { Page } from "playwright";

export const composer = (page: Page) => page.locator("textarea[aria-label='Message']");

export async function send(page: Page, text: string): Promise<void> {
  const box = composer(page);
  await box.waitFor({ state: "visible", timeout: 30_000 });
  await box.fill(text);
  await box.press("Enter");
}

export const sessionRows = (page: Page) => page.locator("li.cx-row-in");
export const runningBadges = (page: Page) =>
  page.locator("li.cx-row-in [role='status'][data-status='running']");
export const newChat = (page: Page) =>
  page.getByRole("button", { name: "New chat", exact: true }).first();

/** The visible model/thinking pill of the composer (opens the picker). */
export const modelPill = (page: Page, model: string) =>
  page.getByText(model, { exact: true }).first();

/**
 * Open a fresh chat and send into it. Waits until the new row is in the
 * sidebar and selected: text typed in the same instant as the click is lost.
 */
export async function startChat(page: Page, text: string): Promise<void> {
  const before = await sessionRows(page).count();
  await newChat(page).click();
  await page.waitForFunction(
    (count) => document.querySelectorAll("li.cx-row-in").length > count,
    before,
    { timeout: 15_000 }
  );
  await page
    .locator("li.cx-row-in button[aria-current='true']")
    .first()
    .waitFor({ timeout: 10_000 });
  await send(page, text);
}
