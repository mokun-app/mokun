// Scene content that is data rather than markup (icons, the facts grid), plus
// the few motions the declarative attributes in engine.js do not cover.
(() => {
  const { ease, prog, lerp, custom, start } = window.Promo;

  const ICONS = {
    code: '<path d="M8.5 8l-4 4 4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13"/>',
    chat: '<path d="M4 5h13v9H9l-5 4z"/><path d="M20 9v8l-3-2"/>',
    palette:
      '<path d="M12 3a9 9 0 100 18c1.5 0 2-1 2-2s-.6-1.6 0-2.4c.7-.9 2 0 3.5-.2A4.6 4.6 0 0021 12c0-5-4-9-9-9z"/><circle cx="8" cy="10.5" r=".9"/><circle cx="12" cy="7.5" r=".9"/><circle cx="16" cy="10.5" r=".9"/>',
    cpu: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M10 10h4v4h-4zM9 3.5v3M15 3.5v3M9 17.5v3M15 17.5v3M3.5 9h3M3.5 15h3M17.5 9h3M17.5 15h3"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l2.5 2.5M19 4l1.5 1.5"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    chart: '<path d="M4 20h16M7 20v-7M12 20V6M17 20v-10"/>',
    clip: '<path d="M20 11.5l-7.8 7.8a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7L9.8 16.9a1.7 1.7 0 01-2.4-2.4l7.4-7.4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    at: '<circle cx="12" cy="12" r="3.8"/><path d="M15.8 8.5v5a2.6 2.6 0 005.2 0V12a9 9 0 10-3.6 7.2"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
    tool: '<path d="M14.5 6a4 4 0 005 5l-8.5 8.5a2.1 2.1 0 01-3-3L16.5 8z"/><path d="M14.5 6l3-2.5"/>',
    tree: '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M6 8.2v7.6M18 9.2c0 4.5-6 4-10.5 7.5"/>',
    rewind: '<path d="M4 12a8 8 0 108-8H7"/><path d="M10 1L7 4l3 3M12 8v4l3 2"/>',
    spark:
      '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    plug: '<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 01-10 0zM12 16v5"/>',
    comment: '<path d="M4 5h16v11H9.5L4 20z"/><path d="M8 9.5h8M8 12.5h5"/>',
    brain:
      '<path d="M9 4a3 3 0 00-3 3 3 3 0 00-2 5 3 3 0 002 5 3 3 0 006 0V7a3 3 0 00-3-3zM15 4a3 3 0 013 3 3 3 0 012 5 3 3 0 01-2 5 3 3 0 01-6 0"/>',
    box: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M4 5.5v15M8 7h8"/>',
    bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
    archive:
      '<rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5V19h14V8.5M10 12.5h4"/>',
    hook: '<path d="M12 3v9a4 4 0 11-4-4"/><circle cx="12" cy="3.8" r="1.3"/><path d="M16 14l-4 4"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    lang: '<path d="M4 6h9M8.5 4v2c0 4-2 7-5 8.5M6 10c1 2.5 3 4 6 5M13 20l4-9 4 9M14.5 17h5"/>',
    heart: '<path d="M12 20s-7-4.3-7-9.5A4 4 0 0112 8a4 4 0 017 2.5c0 5.2-7 9.5-7 9.5z"/>'
  };
  document.querySelectorAll(".ic[data-i]").forEach((el) => {
    el.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[el.dataset.i]}</svg>`;
  });

  // ---------- facts grid ----------
  const FACTS = [
    [
      "brain",
      "Memory that stays home",
      "On-device embeddings and reranker. Full-text, trigram and vector search, fused."
    ],
    ["rewind", "Checkpoints", "A snapshot before every write. Restore the files to any message."],
    [
      "box",
      "Sandboxed shell",
      "OS-level sandbox on macOS, Linux and Windows. Credential files stay out of reach."
    ],
    [
      "bolt",
      "Tuned for local models",
      "KV-cache reuse per chat, tool-call repair, a profile per model family."
    ],
    [
      "plug",
      "MCP, both ways",
      "Connect servers over stdio or HTTP with OAuth — or drive Mokun from another agent."
    ],
    [
      "book",
      "Skills & project rules",
      "SKILL.md, AGENTS.md, CLAUDE.md and friends, read where they already live."
    ],
    ["hook", "Hooks", "Eleven lifecycle events. Fail-closed when you say so."],
    ["archive", "Encrypted backup", "One file, AES-256-GCM, all-or-nothing restore."],
    [
      "phone",
      "iPhone Companion",
      "Pair by QR code. Certificate-pinned, straight to your computer — no relay."
    ],
    ["lang", "Six languages", "English, Deutsch, Español, Français, 日本語, 简体中文."],
    ["heart", "Soul", "Learns how you like to work, project by project."],
    ["comment", "Incognito", "A chat that is deleted when you leave. Nothing sticks."]
  ];
  document.getElementById("grid").innerHTML = FACTS.map(
    ([icon, title, text], n) =>
      `<div class="card cell" data-in="${(91.6 + n * 0.14).toFixed(2)}" data-anim="pop" data-dur="0.6"><div class="fi"><i class="ic"><svg viewBox="0 0 24 24">${ICONS[icon]}</svg></i></div><b>${title}</b><p>${text}</p></div>`
  ).join("");

  // ---------- grain (seeded, so every render is identical) ----------
  (() => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const canvas = document.getElementById("grain");
    const g = canvas.getContext("2d");
    const image = g.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      const v = rnd() * 255;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
      image.data[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  })();

  // ---------- bespoke motion ----------
  const caret = document.getElementById("introCaret");
  custom("intro", (t) => {
    caret.style.opacity = Math.floor(t * 2.4) % 2 === 0 || t < 1.9 ? "1" : "0";
  });

  const modeInd = document.getElementById("modeInd");
  custom("modes", (t) => {
    // The pill's highlight walks Code → Chat → Design, 194 px per step.
    const step = ease.inOut(prog(t, 7.6, 0.5)) + ease.inOut(prog(t, 8.9, 0.5));
    modeInd.style.transform = `translateX(${lerp(0, 194, step)}px)`;
    [0, 1, 2].forEach((i) => {
      document.getElementById(`m${i}`).style.color =
        Math.round(step) === i ? "var(--on-accent)" : "";
    });
  });

  start();
})();
