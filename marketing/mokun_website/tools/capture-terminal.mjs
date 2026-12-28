// Pictures of the terminal client for the website and the README: the real client and runtime in a
// pseudo-terminal, in a home folder of their own, on an invented project with a real bug in it. Only
// the model is scripted (apps/tui/test/fake-model.mjs); reads, the edits and `npm test` really run.
//
//   npm run build && npm run tui:build
//   node marketing/mokun_website/tools/capture-terminal.mjs
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const repo = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const tui = join(repo, "apps/tui/test");
const siteShots = join(repo, "marketing/mokun_website/assets/img/shots");
const readmeShots = join(repo, "docs/images");
/** The scripted model of the first take; each take has its own. */
const FIRST_PORT = 18_766;

/** Ground and text of the drawn terminal: the site's paper and ink, and the app's dark ground. */
const THEMES = { light: "#fffdf9,#2a211c", dark: "#1e1d1c,#ebe9e5" };
const SIZES = { wide: [116, 33], narrow: [56, 34] };

const ASK = "Vouchers are sometimes one cent off. Fix it.";
const PROJECT = {
  "package.json": `{\n  "name": "checkout-api",\n  "version": "2.4.0",\n  "type": "module",\n  "scripts": { "test": "node --test --test-reporter=dot" }\n}\n`,
  ".npmrc": "update-notifier=false\n",
  "README.md": "# checkout-api\n\nPrices, vouchers and orders of the shop.\n",
  "src/total.js": `/** Total of a cart in cents, with the voucher taken off. */
export function cartTotal(items, voucher = 0) {
  let total = 0;
  for (const { price, quantity } of items) {
    total += Math.round(price * (1 - voucher)) * quantity;
  }
  return total;
}
`,
  "test/total.test.js": `import assert from "node:assert/strict";
import { test } from "node:test";
import { cartTotal } from "../src/total.js";

test("adds up a cart", () => {
  assert.equal(cartTotal([{ price: 1999, quantity: 5 }]), 9995);
});

test("takes a voucher off", () => {
  assert.equal(cartTotal([{ price: 2000, quantity: 1 }], 0.15), 1700);
});
`
};

const STORY = {
  model: "qwen3.6-35b-a3b",
  context: 131_072,
  title: "Voucher carts one cent off",
  steps: [
    { call: ["workspace_search", { query: "voucher" }] },
    { call: ["workspace_read", { path: "src/total.js" }] },
    {
      call: [
        "workspace_replace",
        {
          path: "src/total.js",
          edits: [
            {
              old_string: "    total += Math.round(price * (1 - voucher)) * quantity;",
              new_string: "    total += price * quantity;"
            },
            {
              old_string: "  return total;",
              new_string: "  return Math.round(total * (1 - voucher));"
            }
          ]
        }
      ]
    },
    {
      call: [
        "workspace_append",
        {
          path: "test/total.test.js",
          content: `
test("rounds once, on the whole cart", () => {
  assert.equal(cartTotal([{ price: 1999, quantity: 5 }], 0.15), 8496);
});
`
        }
      ]
    },
    { call: ["shell_exec", { command: "npm test" }] },
    {
      // A scripted model has no speed worth showing: held open, the answer's tokens per second
      // round to zero and the client leaves the line out.
      hold: 22_000,
      text: `The voucher was rounded **per item** and then multiplied, so every item carried its own rounding error. Five shirts at €19.99 with 15% off came to €84.95 instead of €84.96.

- \`src/total.js\` adds up the full prices and rounds once, at the end.
- \`test/total.test.js\` has that cart as a new case.

\`npm test\`: all 3 pass.
`
    }
  ]
};

const WAIT = 30_000;
const DONE = "all 3 pass";
const STEPS = (name) => [
  { until: STORY.model, timeout: WAIT, wait: 2500, shot: `home-${name}` },
  { type: ASK, wait: 500 },
  { key: "enter", until: "return Math.round", timeout: WAIT, wait: 1500, shot: `ask-${name}` },
  { key: "enter", until: "rounds once", timeout: WAIT, wait: 1000 },
  { key: "enter", until: "Run this command?", timeout: WAIT, wait: 500 },
  { key: "enter", until: DONE, timeout: WAIT, wait: 1000 },
  { until: "shift+tab mode", timeout: WAIT, wait: 1500, shot: `done-${name}` }
];

/** A home folder with nothing in it but the invented project and the scripted model as LM Studio. */
function stage(port) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "mokun-terminal-")));
  const settings = JSON.stringify({
    provider: "lmstudio",
    lmStudioBaseUrl: `http://127.0.0.1:${port}/v1`,
    defaultModel: STORY.model
  });
  for (const folder of [".config/mokun", "Library/Application Support/mokun"]) {
    mkdirSync(join(home, folder), { recursive: true });
    writeFileSync(join(home, folder, "provider-settings.json"), settings);
  }
  const project = join(home, "checkout-api");
  for (const [file, text] of Object.entries(PROJECT)) {
    mkdirSync(dirname(join(project, file)), { recursive: true });
    writeFileSync(join(project, file), text);
  }
  const git = (...args) => execFileSync("git", ["-C", project, ...args], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "-qm", "start");
  return { home, project };
}

/**
 * Ends the runtime the client started for the invented project, and only that one. Waits until it
 * is gone: a runtime that is still closing writes its folders again after they were removed.
 */
async function endRuntime(project) {
  const runtime = `host/dist/bin.js.*${project}`;
  const isLeft = (tool) => spawnSync(tool, ["-f", runtime]).status === 0;
  if (!isLeft("pkill")) return;
  for (const deadline = Date.now() + WAIT; isLeft("pgrep"); await setTimeout(200)) {
    if (Date.now() > deadline) throw new Error(`The runtime of ${project} does not end.`);
  }
}

async function record({ name, theme, cells: [cols, rows], port, out }) {
  const { home, project } = stage(port);
  const story = join(home, "story.json");
  const steps = join(home, "steps.json");
  writeFileSync(story, JSON.stringify(STORY));
  writeFileSync(steps, JSON.stringify(STEPS(name)));
  const model = spawn(process.execPath, [join(tui, "fake-model.mjs"), port], {
    env: { ...process.env, FAKE_SCRIPT: story },
    stdio: "ignore"
  });
  const env = {
    ...process.env,
    HOME: home,
    MOKUN_TUI_WORKSPACE: project,
    SHOTS: out,
    SHOT_THEME: theme
  };
  try {
    const client = spawn(
      process.execPath,
      [join(tui, "drive.mjs"), cols, rows, steps, "--mode", "ask"],
      { env, stdio: "inherit" }
    );
    await once(client, "exit");
  } finally {
    model.kill();
    await endRuntime(project);
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

/** What a take is called in the terminal's folder, and where its picture goes. */
const PICTURES = [
  ["done-wide", siteShots, "terminal"],
  ["done-narrow", siteShots, "terminal-narrow"],
  ["done-wide", readmeShots, "terminal", { framed: true }],
  ["ask-wide", readmeShots, "terminal-ask", { framed: true }],
  ["home-wide", readmeShots, "terminal-home", { framed: true }]
];

/** Round corners and a hairline: on GitHub's page a bare terminal has no edge. */
async function framed(png) {
  const { width, height } = await sharp(png).metadata();
  const box = (style) =>
    Buffer.from(
      `<svg width="${width}" height="${height}"><rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="22" ${style}/></svg>`
    );
  return sharp(png)
    .composite([
      { input: box('fill="#fff"'), blend: "dest-in" },
      { input: box('fill="none" stroke="#8b817a" stroke-opacity="0.55" stroke-width="2"') }
    ])
    .png()
    .toBuffer();
}

async function publish(raw) {
  for (const [take, folder, name, { framed: frame } = {}] of PICTURES) {
    for (const look of Object.keys(THEMES)) {
      const png = join(raw, `${take}-${look}.png`);
      await sharp(frame ? await framed(png) : png)
        .webp({ quality: 86, effort: 6 })
        .toFile(join(folder, `${name}-${look}.webp`));
    }
    console.log(`[capture] ${name}`);
  }
}

async function render(folder) {
  const executablePath = process.env.MOKUN_CHROMIUM;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".html"))) {
    await page.goto(`file://${join(folder, file)}`);
    const [width, height] = await page.evaluate(() => [
      document.body.offsetWidth,
      document.body.offsetHeight
    ]);
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: join(folder, file.replace(/\.html$/, ".png")) });
  }
  await browser.close();
}

const out = mkdtempSync(join(tmpdir(), "mokun-terminal-shots-"));
const takes = Object.entries(SIZES).flatMap(([size, cells]) =>
  Object.entries(THEMES).map(([look, theme]) => ({ name: `${size}-${look}`, theme, cells, out }))
);
await Promise.all(takes.map((take, index) => record({ ...take, port: FIRST_PORT + index })));
await render(out);
await publish(out);
rmSync(out, { recursive: true, force: true });
