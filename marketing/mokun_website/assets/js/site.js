// The theme switch, the header rule, rise-on-scroll, the nav marker, the tour video, the mode
// switch, the share link, the cache demo and the download cards. The page reads fully without
// this script; the theme itself is set before paint by the inline script in each page's <head>.

const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const systemDark = matchMedia("(prefers-color-scheme: dark)");

function storedTheme() {
  try {
    const theme = localStorage.getItem("mokun-theme");
    return theme === "light" || theme === "dark" ? theme : null;
  } catch {
    return null;
  }
}

function syncToggle() {
  const dark = root.dataset.theme === "dark";
  for (const button of document.querySelectorAll("[data-theme-toggle]")) {
    button.setAttribute("aria-pressed", String(dark));
  }
}

for (const button of document.querySelectorAll("[data-theme-toggle]")) {
  button.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    const apply = () => {
      root.dataset.theme = next;
      try {
        localStorage.setItem("mokun-theme", next);
      } catch {
        /* private mode: the choice lasts for this page only */
      }
      syncToggle();
    };
    if (document.startViewTransition && !calm) document.startViewTransition(apply);
    else apply();
  });
}
systemDark.addEventListener("change", () => {
  if (storedTheme()) return;
  root.dataset.theme = systemDark.matches ? "dark" : "light";
  syncToggle();
});
syncToggle();

// The header gets its paper ground and rule once the hero has scrolled away.
const header = document.querySelector(".top");
if (header) {
  let queued = false;
  const onScroll = () => {
    queued = false;
    header.toggleAttribute("data-scrolled", scrollY > 40);
  };
  addEventListener(
    "scroll",
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(onScroll);
    },
    { passive: true }
  );
  onScroll();
}

// Fade-and-rise as elements enter, staggered by their --i.
const risers = document.querySelectorAll(".rise");
if ("IntersectionObserver" in window) {
  const riser = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute("data-in", "");
        riser.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" }
  );
  for (const el of risers) riser.observe(el);

  // A jump to an anchor skips past risers that never intersect; show them at once, so
  // scrolling back up finds them in place instead of fading in.
  const revealPassed = () => {
    for (const el of risers) {
      if (!el.hasAttribute("data-in") && el.getBoundingClientRect().bottom < 0) {
        el.setAttribute("data-in", "");
        riser.unobserve(el);
      }
    }
  };
  addEventListener("hashchange", () => requestAnimationFrame(revealPassed));
  if (location.hash) addEventListener("load", () => requestAnimationFrame(revealPassed));

  // The nav marks the section in view, and none while a section it does not list is in view.
  const navLinks = [...document.querySelectorAll(".top__links a[href^='#']")];
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.id || entry.target.querySelector("[id]")?.id;
        for (const a of navLinks) {
          a.setAttribute("aria-current", String(a.getAttribute("href") === `#${id}`));
        }
      }
    },
    { rootMargin: "-45% 0px -50% 0px" }
  );
  for (const section of document.querySelectorAll("main section")) spy.observe(section);
} else {
  for (const el of risers) el.setAttribute("data-in", "");
}

// The tour plays silently in a loop, only while it is on screen. Under reduced motion or
// Save-Data it stays on its first frame with controls, so the visitor decides.
for (const video of document.querySelectorAll("video[data-tour]")) {
  const still = calm || navigator.connection?.saveData === true;
  if (still) {
    video.removeAttribute("autoplay");
    video.preload = "none";
    video.pause();
    video.controls = true;
    continue;
  }
  const play = () =>
    video.play().catch(() => {
      // The browser refused autoplay (some power modes do): let the visitor start it.
      video.controls = true;
    });
  // <source media> is only read at load; follow the window across the tall-cut query.
  const tall = video.querySelector("source[media]");
  if (tall) {
    const query = matchMedia(tall.media);
    const wide = tall.nextElementSibling;
    query.addEventListener("change", () => {
      const src = query.matches ? tall.src : wide?.src;
      if (!src || video.currentSrc === src) return;
      video.src = src;
      void play();
    });
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void play();
        else video.pause();
      },
      { threshold: 0.1 }
    ).observe(video);
  } else void play();
}

// "Send yourself the link": the system share sheet where there is one, e-mail otherwise.
for (const link of document.querySelectorAll("[data-share]")) {
  if (!navigator.share) continue;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    void navigator
      .share({ title: link.dataset.shareTitle, url: link.dataset.shareUrl })
      .catch(() => {
        /* the visitor closed the sheet */
      });
  });
}

// The mode switch (WAI-ARIA tabs): click, arrow keys, Home / End.
for (const list of document.querySelectorAll('[role="tablist"]')) {
  const tabs = [...list.querySelectorAll('[role="tab"]')];
  const select = (tab, focus) => {
    for (const other of tabs) {
      const on = other === tab;
      other.setAttribute("aria-selected", String(on));
      other.tabIndex = on ? 0 : -1;
      document.getElementById(other.getAttribute("aria-controls")).hidden = !on;
    }
    if (focus) tab.focus();
  };
  list.addEventListener("click", (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) select(tab, false);
  });
  list.addEventListener("keydown", (event) => {
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const next = {
      ArrowRight: tabs[(index + 1) % tabs.length],
      ArrowLeft: tabs[(index - 1 + tabs.length) % tabs.length],
      Home: tabs[0],
      End: tabs[tabs.length - 1]
    }[event.key];
    if (!next) return;
    event.preventDefault();
    select(next, true);
  });
}

function visitorPlatform() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return "iphone";
  const platform = navigator.userAgentData?.platform ?? navigator.platform ?? "";
  if (/Mac/i.test(platform) || /Macintosh/.test(ua)) return "mac";
  if (/Win/i.test(platform)) return "windows";
  if (/Linux/i.test(platform) && !/Android/.test(ua)) return "linux";
  return null;
}

async function latestRelease(repo) {
  const key = `mokun-release:${repo}`;
  try {
    const cached = sessionStorage.getItem(key);
    if (cached) return JSON.parse(cached);
  } catch {
    /* storage off: ask GitHub every time */
  }
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json" }
  });
  if (!response.ok) return null;
  const release = await response.json();
  const slim = {
    tag: release.tag_name,
    date: release.published_at,
    url: release.html_url,
    assets: (release.assets ?? []).map((a) => ({ name: a.name, url: a.browser_download_url }))
  };
  try {
    sessionStorage.setItem(key, JSON.stringify(slim));
  } catch {
    /* storage off */
  }
  return slim;
}

/** ARM or not: only the high-entropy client hints know (Chromium); everyone else gets x64. */
async function visitorIsArm() {
  try {
    const hints = await navigator.userAgentData?.getHighEntropyValues?.(["architecture"]);
    return hints?.architecture === "arm";
  } catch {
    return false;
  }
}

// The cache demo: the slider recomputes both bars; without this script it shows turn 30.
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
