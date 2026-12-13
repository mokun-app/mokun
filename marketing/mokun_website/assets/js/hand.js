// Motion for the "Hand" variant. Every effect is an enhancement: without this script,
// or under reduced motion, the page shows everything in place.

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Fade-and-rise as elements enter, staggered by their --i.
const riser = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.setAttribute("data-in", "");
      riser.unobserve(entry.target);
    }
  },
  { rootMargin: "0px 0px -10% 0px" }
);
for (const el of document.querySelectorAll(".rise")) riser.observe(el);

// Reading progress and the header rule follow one scroll handler.
const progress = document.querySelector(".progress");
const topBar = document.querySelector(".top");
let framed = false;
function onScroll() {
  framed = false;
  const max = document.documentElement.scrollHeight - innerHeight;
  progress?.style.setProperty("--read", (scrollY / Math.max(1, max)).toFixed(4));
  topBar?.toggleAttribute("data-scrolled", scrollY > 40);
}
addEventListener(
  "scroll",
  () => {
    if (!framed) {
      framed = true;
      requestAnimationFrame(onScroll);
    }
  },
  { passive: true }
);
onScroll();

// The nav marks the section in view.
const navLinks = [...document.querySelectorAll(".top__links a[href^='#']")];
const sections = navLinks
  .map((a) => document.querySelector(a.getAttribute("href")))
  .filter(Boolean);
if (sections.length) {
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        for (const a of navLinks) {
          a.setAttribute("aria-current", String(a.getAttribute("href") === `#${entry.target.id}`));
        }
      }
    },
    { rootMargin: "-45% 0px -50% 0px" }
  );
  for (const section of sections) spy.observe(section);
}

// Devices: the platform switch swaps the laptop's screen and its caption, and cycles on
// its own until someone picks one.
const osTabs = [...document.querySelectorAll(".os-switch [role='tab']")];
const osShots = [...document.querySelectorAll(".laptop__view img")];
const osCaption = document.querySelector(".family__caption");
if (osTabs.length && osShots.length) {
  const captions = JSON.parse(osCaption?.dataset.captions ?? "[]");
  let current = 0;
  let auto = !calm;
  const show = (i) => {
    current = i;
    osTabs.forEach((tab, n) => tab.setAttribute("aria-selected", String(n === i)));
    osShots.forEach((img, n) => img.toggleAttribute("data-on", n === i));
    if (osCaption && captions[i]) osCaption.textContent = captions[i];
  };
  osTabs.forEach((tab, i) =>
    tab.addEventListener("click", () => {
      auto = false;
      show(i);
    })
  );
  let inView = false;
  new IntersectionObserver(([entry]) => (inView = entry.isIntersecting), {
    threshold: 0.4
  }).observe(document.querySelector(".scene3"));
  setInterval(() => {
    if (auto && inView) show((current + 1) % osTabs.length);
  }, 3800);
}
