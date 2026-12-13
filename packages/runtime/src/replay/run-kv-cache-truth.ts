/**
 * CLI: KV-cache ground truth for one Cache-Hunter session window.
 *
 *   npm run kv:truth -- <session.db> [sinceEpochMs] [untilEpochMs]
 *
 * Reads llama.cpp's own `timings` (`cache_n` / `prompt_n`) out of the proxy's
 * stored responses — measured behaviour, not a reconstruction. `kv-audit.mjs`
 * answers the different question of *where* the prefix broke; the percentages
 * of the two are not the same quantity and must not be compared.
 *
 * The cutoff is effectively mandatory: the proxy appends every run to the same
 * DB. Take it before the run you want to measure, or start a fresh capture.
 */

import { collectKvCacheTruth, coldUtilityFamilyHits } from "./kv-cache-truth.js";

const de = (value: number): string => value.toLocaleString("de-DE");

function main(): void {
  const [db, since, until] = process.argv.slice(2);
  if (!db) {
    console.error("usage: npm run kv:truth -- <session.db> [sinceEpochMs] [untilEpochMs]");
    process.exit(2);
  }

  const summary = collectKvCacheTruth(db, since ? Number(since) : 0, until ? Number(until) : 0);

  console.log(`# KV truth — ${summary.requestCount} chat requests`);
  console.log(
    `Reuse gesamt: ${summary.reusePercent.toFixed(1)}%  ` +
      `(cache_n ${de(summary.totalCachedTokens)} / prompt_n ${de(summary.totalPrefilledTokens)})`
  );

  console.log("");
  console.log(["familie", "reqs", "prompt_n", "cache_n", "reuse%", "dur_min"].join("\t"));
  for (const family of summary.families) {
    console.log(
      [
        family.family,
        family.requestCount,
        de(family.promptTokens),
        de(family.cachedTokens),
        `${family.reusePercent.toFixed(1)}%`,
        (family.durationMs / 60000).toFixed(1)
      ].join("\t")
    );
  }

  // A cold request is the signature this whole audit is about: the server threw
  // the conversation away and started over.
  console.log(`\n## Kalte Requests (cache_n = 0): ${summary.coldRequestCount}`);
  for (const request of summary.requests.filter((r) => r.cacheN === 0)) {
    console.log(
      `  ${new Date(request.ts).toLocaleTimeString("de-DE")}  ${request.family.padEnd(16)}` +
        ` prompt_n=${de(request.promptN ?? 0)}  dur=${(request.durationMs / 1000).toFixed(1)}s`
    );
  }

  const coldUtility = Object.entries(coldUtilityFamilyHits(summary));
  console.log(
    `\n## Kalte Utility-Familien: ${
      coldUtility.length
        ? coldUtility.map(([k, v]) => `${k}×${v}`).join(", ")
        : "0 (warm-side-call OK)"
    }`
  );

  console.log(`\n## chat_template_kwargs: ${summary.kwargsVariantCount} Variante(n) (Ziel: 1)`);
  for (const variant of summary.kwargsVariants) console.log(`   ${variant}`);

  console.log(`\n## Nicht-200-Antworten: ${summary.non200Count}`);
  for (const request of summary.requests.filter((r) => r.status !== 200)) {
    console.log(
      `  ${new Date(request.ts).toLocaleTimeString("de-DE")} HTTP ${request.status} ` +
        `${request.family} dur=${request.durationMs}ms`
    );
  }

  console.log(
    `\n## Late-window reuse (last ${summary.lateWindowRequestCount}): ` +
      `${summary.lateWindowReusePercent.toFixed(1)}%`
  );
}

main();
