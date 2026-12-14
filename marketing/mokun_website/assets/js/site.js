// The theme switch, the header rule, rise-on-scroll, the nav marker, the tour video, the platform
// switch, the share link and the release lookup. The page reads fully without this script; the theme itself is set before
// paint by the inline script in each page's <head>.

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

// The platform switch (WAI-ARIA tabs): click, arrow keys, Home / End. It opens on the
// visitor's own desktop system.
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
  const own = tabs.find((tab) => tab.dataset.os && tab.dataset.os === visitorPlatform());
  if (own) select(own, false);
}

// Downloads: the latest GitHub release fills each platform's links and the button for the
// visitor's computer. Before the first release the API answers 404 and the page keeps its
// "with the first release" state.
const downloads = document.querySelector("#download[data-repo]");
if (downloads) void fillDownloads(downloads);

// A declaration, so the platform switch above can call it before this line.
function visitorPlatform() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return "iphone";
  const platform = navigator.userAgentData?.platform ?? navigator.platform ?? "";
  if (/Mac/i.test(platform) || /Macintosh/.test(ua)) return "mac";
  if (/Win/i.test(platform)) return "windows";
  if (/Linux/i.test(platform) && !/Android/.test(ua)) return "linux";
  return null;
}

const ASSET_RULES = {
  mac: /\.(dmg|app\.zip)$/i,
  windows: /setup.*\.exe$/i,
  linux: /\.(deb|rpm)$/i
};

function assetLabel(name, labels) {
  const arm = /(arm64|aarch64)/i.test(name);
  const kind = /\.deb$/i.test(name) ? ".deb " : /\.rpm$/i.test(name) ? ".rpm " : "";
  return `${kind}${arm ? labels.arm : labels.x64}`;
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

async function fillDownloads(section) {
  const labels = JSON.parse(section.dataset.labels);
  const current = visitorPlatform();
  if (current)
    section.querySelector(`[data-platform="${current}"]`)?.setAttribute("data-current", "");
  let release = null;
  try {
    release = await latestRelease(section.dataset.repo);
  } catch {
    release = null;
  }
  if (!release) {
    // Before the first release the buttons say what they really offer.
    for (const label of document.querySelectorAll(
      "[data-hero-download-label], [data-download-primary-label]"
    ))
      label.textContent = labels.soon;
    return;
  }
  for (const [platform, rule] of Object.entries(ASSET_RULES)) {
    const assets = release.assets.filter((asset) => rule.test(asset.name));
    const links = section.querySelector(`[data-platform="${platform}"] [data-links]`);
    if (!links || assets.length === 0) continue;
    links.replaceChildren(
      ...assets.map((asset) => {
        const a = document.createElement("a");
        a.href = asset.url;
        a.textContent = assetLabel(asset.name, labels);
        return a;
      })
    );
  }
  const status = section.querySelector("[data-download-status]");
  const date = release.date ? new Date(release.date).toLocaleDateString(root.lang) : "";
  if (status)
    status.textContent = labels.version.replace("{version}", release.tag).replace("{date}", date);
  const primary = section.querySelector("[data-download-primary]");
  const own =
    current && ASSET_RULES[current]
      ? release.assets.filter((a) => ASSET_RULES[current].test(a.name))
      : [];
  if (primary && own.length > 0) {
    // Linux has two package formats and no way to tell the distribution: point at the card.
    if (current === "linux") {
      primary.href = "#get-linux";
    } else {
      const arm = await visitorIsArm();
      const pick = own.find((a) => /(arm64|aarch64)/i.test(a.name) === arm) ?? own[0];
      primary.href = pick.url;
    }
    section.querySelector("[data-download-primary-label]").textContent = labels.downloadFor.replace(
      "{os}",
      labels.os[current]
    );
  } else if (primary) {
    primary.href = release.url;
  }
}
