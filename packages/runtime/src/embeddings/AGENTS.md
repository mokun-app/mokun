# AGENTS.md — embeddings

Subordinate to the root `AGENTS.md`. Read before adding or tuning a contrastive-match view, a similarity threshold or a calibration pack.

## Calibrating thresholds against the real model

Never guess cosine-similarity thresholds — distributions are model-specific and query→document (asymmetric prompts) differs from document→document. Calibrate against the bundled EmbeddingGemma with realistic positives, **plain-chat anti-examples**, and held-out cases: every gate has a committed pack — `embeddings/calibrate-contrastive-intent.ts` (act-class, writes the replayed fixture) and `embeddings/calibration/run-threshold-calibration.ts` (sniff / act views, tones, research intent, icons, memory, repo context, session search); a new gate adds its pack there, a model switch re-runs both (see `embeddings/contrastive-match.ts` for the methodology and measured margins). Record the measured distribution in a comment next to the constant. Query rows must use `kind: "query"` and prototypes `kind: "document"` — mixing both as documents silently tanks Gemma.
