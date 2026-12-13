// Motion for the "SaaS 2026" variant. Every effect is an enhancement: without this script,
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

// The hero window straightens and grows to full size over the first screen of scrolling.
const windowEl = document.querySelector(".stage__window");
if (windowEl && !calm) {
  let queued = false;
  const update = () => {
    queued = false;
    const rect = windowEl.getBoundingClientRect();
    const progress = Math.min(
      1,
      Math.max(0, 1 - (rect.top - innerHeight * 0.15) / (innerHeight * 0.75))
    );
    windowEl.style.setProperty("--tilt", `${(8 * (1 - progress)).toFixed(2)}deg`);
    windowEl.style.setProperty("--zoom", (0.96 + 0.04 * progress).toFixed(4));
  };
  addEventListener(
    "scroll",
    () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true }
  );
  update();
}

// The tour: the step in the middle of the screen picks the picture beside it.
const steps = [...document.querySelectorAll(".tour__step")];
const pictures = [...document.querySelectorAll(".tour__media img")];
if (steps.length && pictures.length) {
  const show = (index) => {
    steps.forEach((step, i) => step.toggleAttribute("data-on", i === index));
    pictures.forEach((picture, i) => picture.toggleAttribute("data-on", i === index));
  };
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) show(steps.indexOf(entry.target));
      }
    },
    { rootMargin: "-45% 0px -45% 0px" }
  );
  for (const step of steps) watcher.observe(step);
  show(0);
}

// A soft light follows the pointer across each bento tile.
for (const tile of document.querySelectorAll(".tile")) {
  tile.addEventListener("pointermove", (event) => {
    const rect = tile.getBoundingClientRect();
    tile.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    tile.style.setProperty("--my", `${event.clientY - rect.top}px`);
  });
}

// Numbers count up once when they come into view.
const counter = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      counter.unobserve(entry.target);
      const target = Number(entry.target.dataset.count);
      if (calm || !Number.isFinite(target)) continue;
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 1400);
        const eased = 1 - (1 - t) ** 3;
        entry.target.textContent = String(Math.round(target * eased));
        if (t < 1) requestAnimationFrame(step);
      };
      entry.target.textContent = "0";
      requestAnimationFrame(step);
    }
  },
  { threshold: 0.6 }
);
for (const el of document.querySelectorAll("[data-count]")) counter.observe(el);

// Slider arrows move by one card.
for (const slider of document.querySelectorAll(".slider")) {
  const track = slider.querySelector(".slider__track");
  for (const button of slider.querySelectorAll("[data-dir]")) {
    button.addEventListener("click", () => {
      const card = track.querySelector(".slide");
      const by = card ? card.getBoundingClientRect().width + 20 : track.clientWidth * 0.8;
      track.scrollBy({ left: Number(button.dataset.dir) * by, behavior: calm ? "auto" : "smooth" });
    });
  }
}

// Reading progress, the tightening bar, the hero's floating notes and the tour rail all
// follow one scroll handler.
const progress = document.querySelector(".progress");
const topBar = document.querySelector(".top");
const stage = document.querySelector(".stage");
const floats = [...document.querySelectorAll(".float")];
const tourSteps = document.querySelector(".tour__steps");
let framed = false;
function onScroll() {
  framed = false;
  const max = document.documentElement.scrollHeight - innerHeight;
  progress?.style.setProperty("--read", (scrollY / Math.max(1, max)).toFixed(4));
  topBar?.toggleAttribute("data-scrolled", scrollY > 40);
  if (stage && !calm) {
    const rect = stage.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, 1 - rect.top / innerHeight));
    for (const el of floats) el.style.setProperty("--p", p.toFixed(3));
  }
  if (tourSteps) {
    const rect = tourSteps.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (innerHeight / 2 - rect.top) / rect.height));
    tourSteps.style.setProperty("--tour", p.toFixed(3));
  }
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

// The statement lights word by word with the scroll.
const statement = document.querySelector(".statement p");
if (statement) {
  // Screen readers get the sentence whole, not one word at a time.
  const sentence = statement.textContent.replace(/\s+/g, " ").trim();
  const words = [];
  for (const node of [...statement.childNodes]) {
    const brew = node.nodeType === 1 && node.classList.contains("brew");
    const text = node.textContent;
    const parts = text.split(/(\s+)/);
    const frag = document.createDocumentFragment();
    for (const part of parts) {
      if (!part.trim()) {
        frag.append(part);
        continue;
      }
      const span = document.createElement("span");
      span.setAttribute("aria-hidden", "true");
      span.className = brew ? "w brew" : "w";
      span.textContent = part;
      words.push(span);
      frag.append(span);
    }
    node.replaceWith(frag);
  }
  statement.setAttribute("role", "text");
  statement.setAttribute("aria-label", sentence);
  const light = () => {
    const rect = statement.getBoundingClientRect();
    const p = Math.min(
      1,
      Math.max(0, (innerHeight * 0.8 - rect.top) / (rect.height + innerHeight * 0.35))
    );
    // The opening words are lit from the start, so the line never reads as empty.
    const lit = calm ? words.length : Math.max(3, Math.round(p * words.length));
    words.forEach((w, i) => w.toggleAttribute("data-lit", i < lit));
  };
  addEventListener("scroll", () => requestAnimationFrame(light), { passive: true });
  light();
}

// The tour's window title follows the active step.
const chromeTitle = document.querySelector(".tour__chrome span");
if (chromeTitle) {
  const titleWatch = new MutationObserver(() => {
    const on = document.querySelector(".tour__step[data-on]");
    if (on?.dataset.title) chromeTitle.textContent = on.dataset.title;
  });
  for (const step of document.querySelectorAll(".tour__step")) {
    titleWatch.observe(step, { attributes: true, attributeFilter: ["data-on"] });
  }
}

// Highlights: one card active at a time; it advances by itself while the section is on
// screen, and stops for good once the reader takes over.
const hlTrack = document.querySelector(".hl__track");
if (hlTrack) {
  const cards = [...hlTrack.querySelectorAll(".hl__card")];
  const dots = [...document.querySelectorAll(".hl__dots button")];
  const play = document.querySelector(".hl__play");
  const DWELL = 6500;
  let index = 0;
  let playing = !calm;
  let visible = false;
  let started = performance.now();
  let raf = 0;

  const activate = (i) => {
    index = i;
    cards.forEach((card, n) => card.toggleAttribute("data-active", n === i));
    dots.forEach((dot, n) => {
      dot.setAttribute("aria-current", String(n === i));
      dot.style.setProperty("--fill", playing ? "0" : "1");
    });
    started = performance.now();
  };
  const goTo = (i, smooth = true) => {
    const card = cards[i];
    hlTrack.scrollTo({
      left: card.offsetLeft - (hlTrack.clientWidth - card.clientWidth) / 2,
      behavior: smooth && !calm ? "smooth" : "auto"
    });
    activate(i);
  };
  const setPlaying = (on) => {
    playing = on;
    play.setAttribute("aria-label", on ? "Pause" : "Play");
    play.innerHTML = on
      ? '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="2" y="1" width="3.5" height="12" rx="1" fill="currentColor"/><rect x="8.5" y="1" width="3.5" height="12" rx="1" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9.5-5.5z" fill="currentColor"/></svg>';
    started = performance.now();
    dots[index]?.style.setProperty("--fill", on ? "0" : "1");
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (!playing || !visible) return;
    const t = (now - started) / DWELL;
    dots[index]?.style.setProperty("--fill", Math.min(1, t).toFixed(3));
    if (t >= 1) goTo((index + 1) % cards.length);
  };

  // The card nearest the middle of the track is the active one, however it got there.
  const near = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) activate(cards.indexOf(entry.target));
      }
    },
    { root: hlTrack, threshold: 0.6 }
  );
  cards.forEach((card) => near.observe(card));
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (visible) started = performance.now();
    },
    { threshold: 0.35 }
  ).observe(hlTrack);

  dots.forEach((dot, i) =>
    dot.addEventListener("click", () => {
      setPlaying(false);
      goTo(i);
    })
  );
  play.addEventListener("click", () => setPlaying(!playing));
  for (const type of ["pointerdown", "wheel", "touchstart"]) {
    hlTrack.addEventListener(type, () => playing && setPlaying(false), { passive: true });
  }
  setPlaying(playing);
  activate(0);
  raf = requestAnimationFrame(tick);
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
