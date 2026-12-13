// Invented design pages used as project covers in the Design gallery capture.
// Each is a 1280×800 page rendered to a JPEG and served to the capture harness.

const page = (body, css = "") => `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:1280px;height:800px;font-family:Georgia,serif;overflow:hidden;position:relative;${css}}
h1{font-weight:600;letter-spacing:-.02em}.sans{font-family:system-ui,sans-serif}</style>${body}`;

const phone = ([bg, title, line]) =>
  `<div style="width:300px;height:620px;border-radius:44px;background:${bg};padding:48px 32px;border:10px solid #1b1b1b;display:flex;flex-direction:column;justify-content:flex-end;gap:14px">
  <div style="width:120px;height:120px;border-radius:50%;background:#0f766e;opacity:.85;margin-bottom:auto"></div>
  <h1 style="font-size:40px;color:#134e4a">${title}</h1><p class="sans" style="font-size:20px;color:#555">${line}</p>
  <div class="sans" style="margin-top:24px;background:#134e4a;color:#fff;text-align:center;padding:16px;border-radius:30px;font-size:18px">Continue</div></div>`;

const wire = (tall) =>
  `<div style="width:280px;height:560px;border:3px solid #333;border-radius:18px;padding:22px;background:#fff;display:flex;flex-direction:column;gap:16px">
  <div style="height:26px;width:60%;background:#ddd;border-radius:4px"></div>
  <div style="height:${tall ? 230 : 150}px;border:3px solid #333;background:linear-gradient(to top right,transparent 49%,#333 50%,transparent 51%),linear-gradient(to bottom right,transparent 49%,#333 50%,transparent 51%)"></div>
  ${[90, 70, 80, 55].map((w) => `<div style="height:16px;width:${w}%;background:#e4e4e4;border-radius:4px"></div>`).join("")}
  <div style="margin-top:auto;height:46px;border:3px solid #333;border-radius:23px"></div></div>`;

const kpi = ([label, value]) =>
  `<div style="flex:1;background:#fff;border-radius:18px;padding:26px;border:1px solid #e5e5e5"><p style="color:#777;font-size:20px">${label}</p><p style="font-size:46px;font-weight:700;margin-top:10px">${value}</p></div>`;

export const COVERS = {
  "deck-bikeshare-fixed": page(
    `<div style="padding:120px 110px"><p class="sans" style="font-size:22px;letter-spacing:.2em;color:#16a34a">SEED ROUND · 2026</p>
    <h1 style="font-size:150px;line-height:1;margin-top:40px;color:#14123a">Ride<br>Vienna</h1>
    <p class="sans" style="font-size:34px;color:#555;margin-top:40px;max-width:700px">Shared bikes for the last mile — 400 stations by spring.</p></div>
    <div style="position:absolute;right:-120px;bottom:-160px;width:620px;height:620px;border-radius:50%;background:#312c85"></div>
    <div style="position:absolute;right:140px;bottom:120px;width:200px;height:200px;border-radius:50%;background:#16a34a"></div>`,
    "background:#f6f3ea"
  ),
  "app-fitness": page(
    `<div style="display:flex;gap:60px;justify-content:center;align-items:center;height:100%">${[
      ["#e8efe6", "Move gently", "Short sessions that fit your day"],
      ["#f1e7dc", "Rest counts", "We plan recovery like training"],
      ["#e4e9f1", "Start small", "Three minutes is a good start"]
    ]
      .map(phone)
      .join("")}</div>`,
    "background:#faf7f2"
  ),
  "web-notes": page(
    `<div class="sans" style="display:flex;justify-content:space-between;padding:36px 80px;font-size:22px;color:#333"><b>Jotter</b><span>Features · Pricing · Sign in</span></div>
    <div style="padding:90px 80px;text-align:center"><h1 style="font-size:86px;line-height:1.05;color:#1d1b4b">Notes that keep up<br>with your lectures</h1>
    <p class="sans" style="font-size:28px;color:#555;margin:34px auto;max-width:760px">Type, sketch and search everything you learn. Free for students.</p>
    <span class="sans" style="display:inline-block;background:#553f83;color:#fff;padding:20px 44px;border-radius:40px;font-size:24px">Get started</span></div>
    <div style="display:flex;gap:30px;padding:0 80px">${["Search", "Link ideas", "Export"].map((t) => `<div class="sans" style="flex:1;height:170px;border-radius:24px;background:#ece8f6;padding:30px;font-size:26px;color:#3b2f63">${t}</div>`).join("")}</div>`,
    "background:#fbfaff"
  ),
  "wire-recipes": page(
    `<div style="display:flex;gap:70px;justify-content:center;align-items:center;height:100%">${[false, true, false].map(wire).join("")}</div>`,
    "background:#f4f4f1;background-image:radial-gradient(#cfcfc8 2px,transparent 2px);background-size:34px 34px"
  ),
  "dash-shop": page(
    `<div class="sans" style="padding:50px 60px"><h1 style="font-size:40px;color:#111">Orders this week</h1>
    <div style="display:flex;gap:24px;margin:34px 0">${[
      ["Revenue", "€48.2k"],
      ["Orders", "1,284"],
      ["Returns", "2.1%"],
      ["Avg. basket", "€37.5"]
    ]
      .map(kpi)
      .join("")}</div>
    <div style="display:flex;gap:24px"><div style="flex:2;height:380px;background:#fff;border-radius:18px;border:1px solid #e5e5e5;padding:26px;display:flex;align-items:flex-end;gap:18px">${[40, 55, 48, 70, 64, 88, 76].map((h) => `<div style="flex:1;height:${h}%;background:#2f6feb;border-radius:8px 8px 0 0"></div>`).join("")}</div>
    <div style="flex:1;height:380px;background:#fff;border-radius:18px;border:1px solid #e5e5e5;display:flex;align-items:center;justify-content:center"><div style="width:220px;height:220px;border-radius:50%;background:conic-gradient(#2f6feb 0 55%,#f59e0b 55% 82%,#cbd5e1 82%)"><div style="margin:55px;width:110px;height:110px;border-radius:50%;background:#fff"></div></div></div></div></div>`,
    "background:#f3f5f9"
  )
};
