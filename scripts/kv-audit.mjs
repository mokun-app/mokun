#!/usr/bin/env node
/**
 * KV-Cache-Prefix-Audit für Cache-Hunter-Sessions.
 * Usage: node kv-audit.mjs <cache-hunter-session.db>
 * Braucht: sqlite3 im PATH. Keine npm-Deps.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

const db = process.argv[2];
if (!db) {
  console.error("usage: node kv-audit.mjs <session.db> [sinceEpochMs]");
  process.exit(1);
}
// Optional cutoff: the proxy appends to one session DB across runs, so a
// measurement after a code change must ignore everything captured before it —
// otherwise the first new request is diffed against the last old one.
const since = process.argv[3] ? Number(process.argv[3]) : 0;

const sql = `select json_group_array(json_object(
  'id', r.id, 'ts', r.timestamp, 'body', r.body,
  'pt', p.prompt_tokens, 'ct', p.completion_tokens, 'dur', p.duration_ms, 'status', p.status_code))
  from requests r left join responses p on p.request_id = r.id
  where r.path like '%chat/completions%' and r.timestamp > ${since} order by r.timestamp;`;
const rows = JSON.parse(execFileSync("sqlite3", [db, sql], { maxBuffer: 1 << 30 }).toString());

const cs = (c) =>
  c == null
    ? ""
    : typeof c === "string"
      ? c
      : Array.isArray(c)
        ? c.map((p) => (p.type === "text" ? p.text : `[${p.type}]`)).join("")
        : JSON.stringify(c);
// Näherung an das gerenderte ChatML-Template. Absolute Werte sind Näherungen,
// die *Divergenzposition* ist exakt, weil beide Seiten gleich gerendert werden.
const ms = (m) => {
  let s = `<|im_start|>${m.role}\n${cs(m.content)}`;
  if (m.tool_calls) s += `\nTOOLCALLS:${JSON.stringify(m.tool_calls)}`;
  if (m.tool_call_id) s += `\nTCID:${m.tool_call_id}`;
  return s + "<|im_end|>\n";
};
const h = (s) => crypto.createHash("sha1").update(s).digest("hex");
const lcp = (a, b) => {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
};

const R = rows.map((r) => {
  const b = JSON.parse(r.body),
    msgs = b.messages || [];
  const parts = msgs.map(ms),
    tb = b.tools ? JSON.stringify(b.tools) : "";
  return {
    ...r,
    msgs,
    parts,
    tb,
    render: tb + "\n" + parts.join(""),
    nTools: (b.tools || []).length,
    kwargs: JSON.stringify(b.chat_template_kwargs ?? null)
  };
});

console.log(`# KV-Cache-Audit: ${db}\n${R.length} Chat-Requests\n`);
console.log(
  [
    "#",
    "zeit",
    "Δs",
    "msgs",
    "tools",
    "kwargs",
    "ptok",
    "dur_s",
    "reuse%",
    "neu",
    "VERSCHOBEN",
    "klasse"
  ].join("\t")
);

const tot = { neu: 0, moved: 0, dur: 0, brokenDur: 0 };
const klassen = {};
for (let i = 0; i < R.length; i++) {
  const B = R[i];
  if (i === 0) {
    console.log(
      [
        0,
        new Date(B.ts).toLocaleTimeString("de-DE"),
        0,
        B.msgs.length,
        B.nTools,
        B.kwargs,
        B.pt ?? "-",
        ((B.dur || 0) / 1000).toFixed(1),
        "-",
        "-",
        "-",
        "(erster)"
      ].join("\t")
    );
    tot.dur += B.dur || 0;
    continue;
  }
  const A = R[i - 1];
  const cut = lcp(A.render, B.render),
    reuse = (100 * cut) / B.render.length;
  let acc = B.tb.length + 1,
    first = 0;
  for (let j = 0; j < B.parts.length; j++) {
    if (acc >= cut) {
      first = j;
      break;
    }
    acc += B.parts[j].length;
    first = j + 1;
  }
  const prev = new Set(A.parts.map(h));
  let moved = 0,
    neu = 0;
  for (let j = first; j < B.parts.length; j++)
    prev.has(h(B.parts[j])) ? (moved += B.parts[j].length) : (neu += B.parts[j].length);
  let headEnd = A.parts.length;
  while (headEnd > 1 && A.msgs[headEnd - 1]?.role === "system") headEnd -= 1;
  const prevHead = A.tb + "\n" + A.parts.slice(0, headEnd).join("");
  const klasse =
    A.kwargs !== B.kwargs || A.nTools !== B.nTools
      ? "CONFIG-SWITCH"
      : cut >= prevHead.length
        ? "normal"
        : reuse < 5
          ? "KALT"
          : "HISTORY-REWRITE";
  klassen[klasse] = (klassen[klasse] || 0) + 1;
  tot.neu += neu;
  tot.moved += moved;
  tot.dur += B.dur || 0;
  if (klasse !== "normal") tot.brokenDur += B.dur || 0;
  console.log(
    [
      i,
      new Date(B.ts).toLocaleTimeString("de-DE"),
      Math.round((B.ts - A.ts) / 1000),
      B.msgs.length,
      B.nTools,
      B.kwargs,
      B.pt ?? "-",
      ((B.dur || 0) / 1000).toFixed(1),
      reuse.toFixed(1),
      neu,
      moved,
      klasse
    ].join("\t")
  );
}

console.log("\n## Baseline");
const total = tot.neu + tot.moved;
console.log(`echt neue reprozessierte Bytes : ${tot.neu.toLocaleString("de-DE")}`);
console.log(
  `VERSCHOBENE identische Bytes   : ${tot.moved.toLocaleString("de-DE")}  = ${((100 * tot.moved) / total).toFixed(1)} % (Zielwert: < 5 %)`
);
console.log(`Wall-Clock gesamt              : ${(tot.dur / 60000).toFixed(1)} min`);
console.log(
  `davon in gebrochenen Turns     : ${(tot.brokenDur / 60000).toFixed(1)} min  = ${((100 * tot.brokenDur) / tot.dur).toFixed(0)} %`
);
console.log(`Turn-Klassen                   : ${JSON.stringify(klassen)}`);

console.log("\n## Prefix-Stabilität der cachebaren Kopfregion");
for (const [label, key] of [
  ["System-Prompt (msg 0)", (r) => cs(r.msgs[0]?.content)],
  ["Tool-Block (JSON)", (r) => r.tb],
  ["template kwargs", (r) => r.kwargs]
]) {
  const g = new Map();
  R.forEach((r, i) => {
    const k = h(key(r));
    if (!g.has(k)) g.set(k, { len: key(r).length, idx: [] });
    g.get(k).idx.push(i);
  });
  console.log(`${label}: ${g.size} Varianten (Ziel: 1)`);
  for (const v of g.values())
    console.log(`   len=${String(v.len).padStart(6)}  reqs=[${v.idx.join(",")}]`);
}

console.log("\n## Grösster verschobener Block im schlimmsten normalen Turn");
let worst = null;
for (let i = 1; i < R.length; i++) {
  const A = R[i - 1],
    B = R[i];
  if (A.kwargs !== B.kwargs || A.nTools !== B.nTools) continue;
  const cut = lcp(A.render, B.render);
  if ((100 * cut) / B.render.length < 60) continue;
  let acc = B.tb.length + 1,
    first = 0;
  for (let j = 0; j < B.parts.length; j++) {
    if (acc >= cut) {
      first = j;
      break;
    }
    acc += B.parts[j].length;
    first = j + 1;
  }
  const prev = new Set(A.parts.map(h));
  let moved = 0;
  for (let j = first; j < B.parts.length; j++)
    if (prev.has(h(B.parts[j]))) moved += B.parts[j].length;
  if (!worst || moved > worst.moved) worst = { i, first, moved, A, B, prev };
}
if (worst) {
  console.log(
    `Turn ${worst.i - 1} → ${worst.i}: ${worst.moved.toLocaleString("de-DE")} verschobene Bytes ab msg ${worst.first}`
  );
  for (let j = worst.first; j < worst.B.parts.length; j++) {
    const isMoved = worst.prev.has(h(worst.B.parts[j]));
    console.log(
      `  [${String(j).padStart(3)}] ${isMoved ? "VERSCHOBEN" : "neu       "} ${worst.B.msgs[j].role.padEnd(9)} ${String(worst.B.parts[j].length).padStart(6)}  ${JSON.stringify(cs(worst.B.msgs[j].content).slice(0, 60).replace(/\n/g, " "))}`
    );
  }
}

console.log("\n## Nicht-200-Antworten");
const bad = R.filter((r) => r.status && r.status !== 200);
if (!bad.length) console.log("keine");
for (const r of bad)
  console.log(
    `  #${R.indexOf(r)} ${new Date(r.ts).toLocaleTimeString("de-DE")} HTTP ${r.status} dur=${r.dur}ms bodyChars=${r.render.length}`
  );
