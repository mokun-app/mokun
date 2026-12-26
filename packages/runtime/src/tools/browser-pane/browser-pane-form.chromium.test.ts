/**
 * `set_value` against real Chromium on an invented sign-up page: native
 * selects (single and multiple), checkbox, radio, an ARIA switch, text,
 * password, textarea and contenteditable fields, an ARIA combobox and listbox,
 * and the failures that name what a field offers.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGE = `<title>Sign up</title>
<form onsubmit="return false">
  <label>Colour <select id="colour">
    <option value="r">Red</option><option value="g">Green</option>
    <option value="b" disabled>Blue (sold out)</option>
  </select></label>
  <label>Toppings <select id="toppings" multiple>
    <option value="ch">Cheese</option><option value="hm">Ham</option><option value="ol">Olives</option>
  </select></label>
  <label><input type="checkbox" id="news"> Newsletter</label>
  <label><input type="checkbox" id="locked" disabled> Locked box</label>
  <label style="display: inline-block; padding: 6px; background: #eee"><input type="checkbox" id="terms" style="position: absolute; opacity: 0; width: 1px; height: 1px"><span style="display: inline-block; width: 120px">Accept terms</span></label>
  <label><input type="checkbox" id="gone" style="display: none"> <span>Hidden box</span></label>
  <fieldset><legend>Size</legend>
    <label><input type="radio" name="size" value="s"> Small</label>
    <label><input type="radio" name="size" value="l"> Large</label>
  </fieldset>
  <div role="switch" tabindex="0" aria-checked="false" aria-label="Dark mode" id="dark" style="width: 40px; height: 20px; background: #999"></div>
  <div role="switch" tabindex="0" aria-checked="false" aria-label="Stubborn" id="stubborn" style="width: 40px; height: 20px; background: #999"></div>
  <label>Name <input id="name" maxlength="8"></label>
  <label>Secret <input id="secret" type="password"></label>
  <label>Bio <textarea id="bio"></textarea></label>
  <div id="notes" contenteditable="true" role="textbox" aria-label="Notes"></div>
  <label>Born <input id="born" type="date"></label>
  <label for="city">City</label>
  <input id="city" role="combobox" aria-controls="cities" aria-expanded="false" autocomplete="off">
  <ul id="cities" role="listbox" hidden>
    <li role="option">Oslo</li><li role="option">Osaka</li><li role="option">Lima</li>
  </ul>
  <ul id="langs" role="listbox" aria-label="Languages" aria-multiselectable="true">
    <li role="option" aria-selected="false">Norwegian</li>
    <li role="option" aria-selected="true">Japanese</li>
    <li role="option" aria-selected="false">Spanish</li>
  </ul>
</form>
<pre id="log"></pre>
<script>
const log = (line) => { document.getElementById("log").textContent += line + "\\n"; };
for (const id of ["colour", "toppings", "news", "name", "secret", "bio", "born", "city"]) {
  const el = document.getElementById(id);
  el.addEventListener("input", () => log("input " + id));
  el.addEventListener("change", () => log("change " + id + "=" + (el.type === "checkbox" ? el.checked : el.type === "password" ? "(hidden)" : el.value)));
}
document.querySelectorAll("input[name=size]").forEach((r) => r.addEventListener("change", () => log("size=" + r.value)));
document.getElementById("notes").addEventListener("input", (e) => log("input notes=" + e.target.textContent));
document.getElementById("dark").addEventListener("click", (e) => {
  const el = e.currentTarget; el.setAttribute("aria-checked", String(el.getAttribute("aria-checked") !== "true")); log("dark=" + el.getAttribute("aria-checked"));
});
document.getElementById("stubborn").addEventListener("click", () => log("stubborn clicked"));
const city = document.getElementById("city"), cities = document.getElementById("cities");
const open = (on) => { cities.hidden = !on; city.setAttribute("aria-expanded", String(on)); };
city.addEventListener("click", () => open(true));
city.addEventListener("input", () => {
  open(true);
  [...cities.children].forEach((o) => { o.hidden = !o.textContent.toLowerCase().includes(city.value.toLowerCase()); });
});
cities.addEventListener("click", (e) => { city.value = e.target.textContent; open(false); log("city=" + city.value); });
document.getElementById("langs").addEventListener("click", (e) => {
  const o = e.target.closest("[role=option]"); if (!o) return;
  o.setAttribute("aria-selected", String(o.getAttribute("aria-selected") !== "true"));
  log("langs=" + [...document.querySelectorAll("#langs [aria-selected=true]")].map((x) => x.textContent).join("+"));
});
</script>`;

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function openForm(): Promise<void> {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
  expect((await host.navigate(base, "agent")).ok).toBe(true);
}

async function logText(): Promise<string> {
  return (await host!.agent.readText()).text;
}

const set = (target: Record<string, unknown>, value: string | boolean | string[]) =>
  host!.interactions.setValue(target, value);

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("set_value (Chromium)", () => {
  it("picks a select option by label and by value, and several in a multiple select", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    const byLabel = await set({ role: "combobox", name: "Colour" }, "Green");
    expect(byLabel.ok).toBe(true);
    expect(byLabel.detail).toContain("selected “Green”");
    const byValue = await set({ selector: "#colour" }, "r");
    expect(byValue.detail).toContain("selected “Red”");
    const many = await set({ selector: "#toppings" }, ["Cheese", "ol"]);
    expect(many.ok).toBe(true);
    expect(many.detail).toContain("selected “Cheese, Olives”");
    const log = await logText();
    expect(log).toContain("change colour=g");
    expect(log).toContain("change toppings");
  }, 60_000);

  it("writes a text field named by a snapshot ref, as the model names it", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    const snapshot = await host!.agent.snapshot();
    const ref = /textbox "Bio" [^\n]*?\[ref=(\w+)\]|textbox "Bio" \[ref=(\w+)\]/.exec(
      snapshot.snapshot!
    );
    const written = await set({ ref: ref![1] ?? ref![2] }, "Grows tulips");
    expect(written.error).toBeUndefined();
    expect(written.ok).toBe(true);
    expect(await logText()).toContain("change bio=Grows tulips");
  }, 60_000);

  it("names the options a select offers when the value is not one of them", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    const missing = await set({ selector: "#colour" }, "Purple");
    expect(missing.ok).toBe(false);
    expect(missing.error).toBe(
      "“#colour” has no option “Purple”; it offers: “Red”, “Green”, “Blue (sold out)”."
    );
    const disabled = await set({ selector: "#colour" }, "Blue (sold out)");
    expect(disabled.error).toContain("is disabled");
    const wrongType = await set({ selector: "#colour" }, true);
    expect(wrongType.error).toMatch(
      /is a select; pass an option label or value as text \(it offers: “Red”/
    );
    const tooMany = await set({ selector: "#colour" }, ["Red", "Green"]);
    expect(tooMany.error).toContain("takes one option");
  }, 60_000);

  it("turns a checkbox, a radio and a switch on and off", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    expect((await set({ role: "checkbox", name: "Newsletter" }, true)).detail).toContain(
      "checked=true"
    );
    expect((await set({ role: "checkbox", name: "Newsletter" }, "false")).detail).toContain(
      "checked=false"
    );
    // A label's text stands for its control.
    expect((await set({ text: "Newsletter" }, true)).ok).toBe(true);
    expect((await set({ role: "radio", name: "Large" }, true)).ok).toBe(true);
    const off = await set({ role: "radio", name: "Large" }, false);
    expect(off.error).toContain("can only be turned on");
    const dark = await set({ role: "switch", name: "Dark mode" }, true);
    expect(dark.detail).toContain("checked=true");
    const again = await set({ role: "switch", name: "Dark mode" }, true);
    expect(again.ok).toBe(true);
    expect(await logText()).toContain("size=l");
    const text = await set({ role: "checkbox", name: "Newsletter" }, "yes");
    expect(text.error).toBe("“Newsletter” is a checkbox; pass true or false.");
    const locked = await set({ selector: "#locked" }, true);
    expect(locked.error).toContain("is disabled");
    const log = await logText();
    expect(log.match(/dark=true/g)).toHaveLength(1);
  }, 60_000);

  it("turns on a checkbox that a styled label covers", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    const terms = await set({ role: "checkbox", name: "Accept terms" }, true);
    expect(terms.ok).toBe(true);
    expect(terms.detail).toContain("checked=true");
    const gone = await set({ selector: "#gone" }, true);
    expect(gone.ok).toBe(true);
    expect(gone.detail).toContain("checked=true");
    expect((await set({ selector: "#gone" }, false)).detail).toContain("checked=false");
  }, 60_000);

  it("replaces the content of text, password, textarea, date and contenteditable fields", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    await set({ selector: "#name" }, "abc");
    const name = await set({ role: "textbox", name: "Name" }, "Lena Overlong");
    expect(name.detail).toContain("value now “Lena Ove”");
    expect(name.detail).toContain("kept something other than what was asked");
    expect(await logText()).toContain("change name=Lena Ove");

    const secret = await set({ selector: "#secret" }, "hunter2-never-shown");
    expect(secret.ok).toBe(true);
    expect(JSON.stringify(secret)).not.toContain("hunter2");
    expect(secret.detail).toContain("value set (hidden)");

    expect((await set({ selector: "#bio" }, "Line one\nLine two")).detail).toContain("Line one");
    expect((await set({ selector: "#born" }, "1990-04-02")).detail).toContain("1990-04-02");
    const bad = await set({ selector: "#born" }, "not a date");
    expect(bad.ok).toBe(false);

    const notes = await set({ role: "textbox", name: "Notes" }, "first");
    expect(notes.detail).toContain("value now “first”");
    await set({ role: "textbox", name: "Notes" }, "second");
    const log = await logText();
    expect(log).toContain("input notes=second");
    expect(log).not.toContain("hunter2");
    const cleared = await set({ selector: "#bio" }, "");
    expect(cleared.detail).toContain("value now “”");
    const bool = await set({ selector: "#bio" }, true);
    expect(bool.error).toBe("“#bio” is a text area; pass the text as a string.");
  }, 60_000);

  it("opens an ARIA combobox and picks the option by its name, typing when none matches", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    const picked = await set({ role: "combobox", name: "City" }, "Lima");
    expect(picked.ok).toBe(true);
    expect(picked.detail).toContain("shows “Lima”");
    expect(await logText()).toContain("city=Lima");

    const typed = await set({ role: "combobox", name: "City" }, "sak");
    expect(typed.ok).toBe(true);
    expect(typed.detail).toContain("shows “Osaka”");

    const unknown = await set({ role: "combobox", name: "City" }, "Atlantis");
    expect(unknown.ok).toBe(false);
    expect(unknown.error).toMatch(/has no option named “Atlantis”; it offers:/);
  }, 60_000);

  it("sets the selection of a multi-select ARIA listbox", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    const set1 = await set({ role: "listbox", name: "Languages" }, ["Norwegian", "Spanish"]);
    expect(set1.ok).toBe(true);
    expect(set1.detail).toContain("selected “Norwegian, Spanish”");
    const bad = await set({ role: "listbox", name: "Languages" }, "Klingon");
    expect(bad.error).toContain("“Norwegian”, “Japanese”, “Spanish”");
  }, 60_000);

  it("says a click that changed nothing, and refuses a point or a non-field", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openForm();
    const stubborn = await set({ role: "switch", name: "Stubborn" }, true);
    expect(stubborn.ok).toBe(false);
    expect(stubborn.error).toContain("stayed unchecked after a click");
    const point = await set({ x: 10, y: 10 }, "x");
    expect(point.error).toContain("not a point");
    const legend = await set({ text: "Size" }, "x");
    expect(legend.ok).toBe(false);
    expect(legend.error).toMatch(
      /is a (fieldset|group|legend)|not a form field set_value can write/
    );
  }, 60_000);
});
