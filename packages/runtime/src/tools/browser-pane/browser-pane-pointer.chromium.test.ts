/**
 * The pointer actions against real Chromium on an invented page: a hover menu,
 * a native-draggable list, a pointer-event slider, a list that swaps one
 * neighbour per pointer event, and clicks with a button, a count and held keys.
 * Everything the page does is written to a log the test reads back as text.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGE = `<title>Workbench</title>
<style>
  body { margin: 0; font: 16px sans-serif; }
  .abs { position: absolute; }
  #menu-host { left: 20px; top: 20px; }
  #menu-panel { display: none; }
  #css-host { left: 220px; top: 20px; }
  #css-panel { display: none; }
  #css-host:hover #css-panel { display: block; }
  li { list-style: none; padding: 8px; margin: 2px; background: #ddd; width: 160px; }
  #native { left: 20px; top: 120px; margin: 0; padding: 0; }
  #swap { left: 220px; top: 120px; margin: 0; padding: 0; }
  #track { left: 420px; top: 140px; width: 300px; height: 12px; background: #ccc; }
  #thumb { position: absolute; left: 0; top: -4px; width: 20px; height: 20px; background: #36c; touch-action: none; }
  #zone { left: 20px; top: 330px; width: 200px; height: 60px; background: #eee; }
  #word { left: 260px; top: 340px; }
  #spot { left: 420px; top: 330px; width: 100px; height: 50px; background: #fd8; }
  #log { left: 20px; top: 430px; white-space: pre; font: 13px monospace; }
</style>
<div id="menu-host" class="abs"><button id="menu-btn">Account</button>
  <div id="menu-panel"><a href="#">Sign out</a></div></div>
<div id="css-host" class="abs"><button>Help</button><div id="css-panel"><a href="#">Docs</a></div></div>
<ul id="native" class="abs"><li draggable="true">Alpha</li><li draggable="true">Bravo</li><li draggable="true">Charlie</li></ul>
<ul id="swap" class="abs"><li>Delta</li><li>Echo</li><li>Foxtrot</li></ul>
<div id="track" class="abs"><div id="thumb"></div></div>
<div id="zone" class="abs">Right-click zone</div>
<span id="word" class="abs">Quokka</span>
<div id="spot" class="abs">Spot</div>
<div id="log" class="abs"></div>
<script>
const log = (line) => { document.getElementById("log").textContent += line + "\\n"; };
const btn = document.getElementById("menu-btn");
btn.addEventListener("mouseenter", () => setTimeout(() => {
  document.getElementById("menu-panel").style.display = "block"; log("menu opened");
}, 120));
let dragged;
document.querySelectorAll("#native li").forEach((li) => {
  li.addEventListener("dragstart", (e) => { dragged = li; e.dataTransfer.setData("text/plain", li.textContent); setTimeout(() => { li.style.opacity = "0.4"; }, 0); });
  li.addEventListener("dragover", (e) => e.preventDefault());
  li.addEventListener("drop", (e) => {
    e.preventDefault();
    const kids = [...li.parentNode.children];
    if (kids.indexOf(dragged) < kids.indexOf(li)) li.after(dragged); else li.before(dragged);
    log("order " + [...li.parentNode.children].map((k) => k.textContent).join(","));
  });
  li.addEventListener("dragend", () => { li.style.opacity = "1"; });
});
const thumb = document.getElementById("thumb"), track = document.getElementById("track");
let sliding = false;
thumb.addEventListener("pointerdown", (e) => { thumb.setPointerCapture(e.pointerId); sliding = true; });
thumb.addEventListener("pointermove", (e) => {
  if (!sliding) return;
  const x = Math.max(0, Math.min(280, e.clientX - track.getBoundingClientRect().left - 10));
  thumb.style.left = x + "px"; thumb.dataset.value = String(Math.round((x / 280) * 100));
});
thumb.addEventListener("pointerup", () => { sliding = false; log("slider " + thumb.dataset.value); });
const swap = document.getElementById("swap");
let held = null;
swap.addEventListener("pointerdown", (e) => { const li = e.target.closest("li"); if (li) held = { li, x: e.clientX, y: e.clientY, on: false }; });
window.addEventListener("pointermove", (e) => {
  if (!held) return;
  if (!held.on) { if (Math.hypot(e.clientX - held.x, e.clientY - held.y) < 8) return; held.on = true; }
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest("#swap li");
  if (!over || over === held.li) return;
  const kids = [...swap.children];
  if (Math.abs(kids.indexOf(over) - kids.indexOf(held.li)) !== 1) return;
  if (kids.indexOf(held.li) < kids.indexOf(over)) over.after(held.li); else over.before(held.li);
});
window.addEventListener("pointerup", () => { if (held) log("swap " + [...swap.children].map((k) => k.textContent).join(",")); held = null; });
document.getElementById("zone").addEventListener("contextmenu", (e) => { e.preventDefault(); log("contextmenu zone"); });
document.getElementById("word").addEventListener("dblclick", () => log("selected " + getSelection().toString()));
const modifiers = (e) => ["ctrl", "meta", "shift", "alt"].filter((k) => e[k + "Key"]).join("+") || "none";
const spot = document.getElementById("spot");
spot.addEventListener("click", (e) => log("click spot mods=" + modifiers(e) + " detail=" + e.detail));
spot.addEventListener("auxclick", (e) => log("auxclick button=" + e.button));
</script>`;

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function openWorkbench(): Promise<void> {
  server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
  expect((await host.navigate(base, "agent")).ok).toBe(true);
}

async function logLines(): Promise<string[]> {
  const read = await host!.agent.readText();
  const at = read.text.indexOf("Right-click zone");
  return read.text
    .slice(at)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const item = (list: string, n: number) => ({ selector: `#${list} li:nth-child(${n})` });

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("pointer actions (Chromium)", () => {
  it("hover opens a menu that a script or CSS draws on mouseenter / :hover", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    const hovered = await host!.interactions.hover({ role: "button", name: "Account" });
    expect(hovered.ok).toBe(true);
    expect(await logLines()).toContain("menu opened");
    expect((await host!.agent.click({ text: "Sign out" })).ok).toBe(true);

    expect((await host!.interactions.hover({ role: "button", name: "Help" })).ok).toBe(true);
    expect((await host!.agent.click({ text: "Docs" })).ok).toBe(true);

    const point = await host!.interactions.hover({ x: 30, y: 200 });
    expect(point.ok).toBe(true);
  }, 60_000);

  it("drags a native-draggable list item onto another", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    const dragged = await host!.interactions.drag(item("native", 1), item("native", 3));
    expect(dragged.ok).toBe(true);
    expect(await logLines()).toContain("order Bravo,Charlie,Alpha");
  }, 60_000);

  it("moves a pointer-events slider to a point and to an element", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    const toPoint = await host!.interactions.drag({ selector: "#thumb" }, { x: 570, y: 146 });
    expect(toPoint.ok).toBe(true);
    const toEnd = await host!.interactions.drag({ selector: "#thumb" }, { x: 800, y: 146 });
    expect(toEnd.ok).toBe(true);
    const lines = await logLines();
    expect(lines.filter((line) => line.startsWith("slider"))).toEqual(["slider 50", "slider 100"]);
  }, 60_000);

  it("walks a pointer sortable that swaps one neighbour per move", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    const dragged = await host!.interactions.drag(item("swap", 1), item("swap", 3));
    expect(dragged.ok).toBe(true);
    expect(await logLines()).toContain("swap Echo,Foxtrot,Delta");
  }, 60_000);

  it("says which end of a drag failed", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    const noStart = await host!.interactions.drag({ selector: "#nothing" }, item("native", 1));
    expect(noStart.error).toMatch(/^Drag failed at the start: No element matches/);
    const noDrop = await host!.interactions.drag(item("native", 1), { selector: "#nowhere" });
    expect(noDrop.error).toMatch(/^Drag failed at the drop point: No element matches/);
    expect((await logLines()).some((line) => line.startsWith("order"))).toBe(false);
  }, 60_000);

  it("right-click reaches the page's own contextmenu handler", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    const clicked = await host!.agent.click({ selector: "#zone" }, { button: "right" });
    expect(clicked.ok).toBe(true);
    expect(await logLines()).toContain("contextmenu zone");
  }, 60_000);

  it("double-click selects the word; a middle click reaches auxclick", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    expect((await host!.agent.click({ selector: "#word" }, { count: 2 })).ok).toBe(true);
    expect((await host!.agent.click({ selector: "#spot" }, { button: "middle" })).ok).toBe(true);
    const lines = await logLines();
    expect(lines).toContain("selected Quokka");
    expect(lines).toContain("auxclick button=1");
  }, 60_000);

  it("holds modifiers during a click on an element and on a point", async () => {
    if (!(await loadPlaywrightModule())) return;
    await openWorkbench();
    expect((await host!.agent.click({ selector: "#spot" }, { modifiers: ["Shift"] })).ok).toBe(
      true
    );
    expect(
      (await host!.agent.click({ selector: "#spot" }, { modifiers: ["Meta", "Alt"], count: 2 })).ok
    ).toBe(true);
    expect((await host!.agent.click({ x: 450, y: 350 }, { modifiers: ["Alt"] })).ok).toBe(true);
    const clicks = (await logLines()).filter((line) => line.startsWith("click spot"));
    expect(clicks).toEqual([
      "click spot mods=shift detail=1",
      "click spot mods=meta+alt detail=1",
      "click spot mods=meta+alt detail=2",
      "click spot mods=alt detail=1"
    ]);
    // A later plain click must not inherit the held keys.
    expect((await host!.agent.click({ selector: "#spot" })).ok).toBe(true);
    expect((await logLines()).at(-1)).toBe("click spot mods=none detail=1");
  }, 60_000);
});
