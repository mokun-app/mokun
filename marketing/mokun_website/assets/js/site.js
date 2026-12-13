// Theme toggle, the hero's mode switch, the header hairline and reveal-on-scroll.
// The page reads fully without this script.

const root = document.documentElement;

function effectiveTheme() {
  const set = root.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function syncToggle() {
  const dark = effectiveTheme() === "dark";
  for (const button of document.querySelectorAll("[data-theme-toggle]")) {
    button.setAttribute("aria-pressed", String(dark));
    const de = root.lang === "de";
    const label = dark
      ? de
        ? "Helles Design"
        : "Switch to light theme"
      : de
        ? "Dunkles Design"
        : "Switch to dark theme";
    button.setAttribute("aria-label", label);
  }
}

for (const button of document.querySelectorAll("[data-theme-toggle]")) {
  button.addEventListener("click", () => {
    const next = effectiveTheme() === "dark" ? "light" : "dark";
    const apply = () => {
      root.dataset.theme = next;
      try {
        localStorage.setItem("mokun-theme", next);
      } catch {
        /* private mode: the choice lasts for this page only */
      }
      syncToggle();
    };
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(apply);
    } else {
      apply();
    }
  });
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncToggle);
syncToggle();

// Mode switch (WAI-ARIA tabs): click, arrow keys, Home / End.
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

const header = document.querySelector(".site-header");
if (header) {
  const onScroll = () => header.toggleAttribute("data-scrolled", scrollY > 8);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute("data-shown", "");
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" }
  );
  for (const el of document.querySelectorAll(".reveal")) observer.observe(el);
} else {
  for (const el of document.querySelectorAll(".reveal")) el.setAttribute("data-shown", "");
}

// Downloads: the latest GitHub release fills each platform's links and the button for the
// visitor's computer. Before the first release the API answers 404 and the page keeps its
// "with the first release" state.
const downloads = document.querySelector("#download[data-repo]");
if (downloads) void fillDownloads(downloads);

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
  if (!release) return;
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
  const date = release.date
    ? new Date(release.date).toLocaleDateString(document.documentElement.lang)
    : "";
  if (status)
    status.textContent = labels.version.replace("{version}", release.tag).replace("{date}", date);
  const primary = section.querySelector("[data-download-primary]");
  const own =
    current && ASSET_RULES[current]
      ? release.assets.filter((a) => ASSET_RULES[current].test(a.name))
      : [];
  if (primary && own.length > 0) {
    const arm = /arm|aarch/i.test(navigator.userAgentData?.architecture ?? "");
    const pick = own.find((a) => /(arm64|aarch64)/i.test(a.name) === arm) ?? own[0];
    primary.href = pick.url;
    section.querySelector("[data-download-primary-label]").textContent = labels.downloadFor.replace(
      "{os}",
      labels.os[current]
    );
  } else if (primary) {
    primary.href = release.url;
  }
}
