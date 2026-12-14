// v2 draft: the cache demo and the sticky download bar. Everything else (theme, tour, rise,
// downloads) comes from assets/js/site.js. The page shows turn 30 without this script.

const demo = document.querySelector("[data-cache]");
if (demo) {
  const start = Number(demo.dataset.start);
  const grow = Number(demo.dataset.grow);
  const rate = Number(demo.dataset.rate);
  const slider = demo.querySelector('input[type="range"]');
  const max = (start + grow * (Number(slider.max) - 1)) / rate;
  const fmt = (seconds) =>
    seconds < 120
      ? `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`
      : `${(seconds / 60).toFixed(1)} min`;
  const set = (selector, text) => {
    const el = demo.querySelector(selector);
    if (el) el.textContent = text;
  };
  const update = () => {
    const turn = Number(slider.value);
    const context = start + grow * (turn - 1);
    const cold = context / rate;
    const warm = (turn === 1 ? start : grow) / rate;
    // Without reuse every turn reads the whole conversation; with it, only the new part.
    const coldTotal = (turn * start + (grow * turn * (turn - 1)) / 2) / rate;
    const warmTotal = context / rate;
    set("[data-turn]", String(turn));
    set("[data-context]", context.toLocaleString("en-US"));
    set('[data-each="cold"]', fmt(cold));
    set('[data-each="warm"]', fmt(warm));
    set('[data-total="cold"]', fmt(coldTotal));
    set('[data-total="warm"]', fmt(warmTotal));
    demo.querySelector('[data-bar="cold"]').style.width =
      `${Math.max(0.6, (cold / max) * 100).toFixed(1)}%`;
    demo.querySelector('[data-bar="warm"]').style.width =
      `${Math.max(0.6, (warm / max) * 100).toFixed(1)}%`;
  };
  slider.addEventListener("input", update);
}

// The bar shows once the hero's button has scrolled away, and steps aside at the download.
const bar = document.querySelector("[data-sticky]");
const hero = document.querySelector(".hero2 .ctas");
const download = document.querySelector("#download");
if (bar && hero && download && "IntersectionObserver" in window) {
  const seen = new Map();
  const watch = new IntersectionObserver((entries) => {
    for (const entry of entries) seen.set(entry.target, entry.isIntersecting);
    const heroGone = seen.get(hero) === false && hero.getBoundingClientRect().top < 0;
    bar.hidden = !heroGone || seen.get(download) === true;
    // Drawn even while hidden (it slides), so keep it out of reach until it shows.
    bar.inert = bar.hidden;
  });
  watch.observe(hero);
  watch.observe(download);
}

// Downloads: each button starts on the latest release page; once GitHub names the files, it
// points at its own file. The visitor's system gets the "This computer" mark, and on Windows
// on ARM the ARM installer becomes the main button.
const get = document.querySelector("[data-releases]");
const ASSETS = {
  "mac-dmg": /\.dmg$/i,
  "win-x64": /setup.*x64\.exe$/i,
  "win-arm64": /setup.*arm64\.exe$/i,
  "deb-x64": /(amd64|x86_64).*\.deb$/i,
  "deb-arm64": /(arm64|aarch64).*\.deb$/i,
  "rpm-x64": /(amd64|x86_64).*\.rpm$/i,
  "rpm-arm64": /(arm64|aarch64).*\.rpm$/i
};
if (get) {
  const own = typeof visitorPlatform === "function" ? visitorPlatform() : null;
  const card = own && get.querySelector(`[data-platform="${own}"]`);
  if (card) card.setAttribute("data-current", "");
  if (own === "windows" && typeof visitorIsArm === "function") {
    void visitorIsArm().then((arm) => {
      if (!arm) return;
      const [x64, armLink] = ["win-x64", "win-arm64"].map((id) =>
        get.querySelector(`[data-asset="${id}"]`)
      );
      if (!x64 || !armLink) return;
      [x64.className, armLink.className] = [armLink.className, x64.className];
      armLink.prepend(...x64.querySelectorAll("svg"));
      armLink.parentElement.prepend(armLink);
    });
  }
  const repo = get.dataset.releases
    .replace("https://github.com/", "")
    .replace("/releases/latest", "");
  void (typeof latestRelease === "function" ? latestRelease(repo) : Promise.resolve(null))
    .then((release) => {
      if (!release) return;
      for (const link of get.querySelectorAll("[data-asset]")) {
        const asset = release.assets.find((a) => ASSETS[link.dataset.asset]?.test(a.name));
        if (asset) link.href = asset.url;
      }
    })
    .catch(() => {
      /* no release yet, or GitHub unreachable: the buttons keep the release page */
    });
}
