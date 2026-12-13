/**
 * Two invented English workspaces for the memory-recall pack
 * (`packs-memory-recall.ts`): a note-sync CLI and a nightly ETL project.
 * Every project, host and number is fictional.
 */

import { m, q, type PackWorkspace } from "./packs-memory-recall-types.js";

export const ORBIT: PackWorkspace = {
  hash: "ws-orbit",
  memories: [
    // Version pairs: a stale memory and the newer one that replaces it.
    m(
      "sync-transport-old",
      "decision",
      0.5,
      260,
      "Sync uses plain HTTP polling every 30 seconds against the relay.",
      "sync relay polling"
    ),
    m(
      "sync-transport",
      "decision",
      0.9,
      14,
      "Sync uses a WebSocket connection to the relay; polling was removed after the 2.0 rewrite.",
      "sync relay websocket"
    ),
    m(
      "lockfile-old",
      "convention",
      0.5,
      300,
      "Dependencies are pinned with a yarn.lock file committed to the repo.",
      "deps lockfile yarn"
    ),
    m(
      "lockfile",
      "convention",
      0.9,
      20,
      "Dependencies are pinned with pnpm-lock.yaml; yarn.lock files must not be committed.",
      "deps lockfile pnpm"
    ),
    m(
      "test-runner-old",
      "convention",
      0.5,
      280,
      "Unit tests run with mocha and chai, started by npm test.",
      "testing mocha"
    ),
    m(
      "test-runner",
      "convention",
      0.9,
      25,
      "Unit tests run with vitest; run npx vitest run for the whole suite, mocha is gone.",
      "testing vitest"
    ),
    // Old facts that fresher memories only partly overlap with.
    m(
      "conflict-rule",
      "decision",
      0.7,
      210,
      "When two devices edit the same note, the later edit wins unless both touch the same paragraph; then a conflict file with a .conflict suffix is written.",
      "conflict merge notes"
    ),
    m(
      "note-template",
      "convention",
      0.9,
      3,
      "Editors must keep the note template header intact when editing release notes.",
      "templates editing"
    ),
    m(
      "crypto-choice",
      "decision",
      0.6,
      330,
      "Notes are encrypted with XChaCha20-Poly1305 using a key derived from the passphrase through argon2id.",
      "encryption argon2 crypto"
    ),
    m(
      "tls-ciphers",
      "fact",
      0.9,
      2,
      "Release notes list the cipher suites that the TLS proxy accepts.",
      "release tls"
    ),
    m(
      "data-dir",
      "project-structure",
      0.6,
      180,
      "Local state lives in ~/.local/share/orbit; the sqlite database is state.db and attachments sit in blobs/.",
      "paths sqlite"
    ),
    m(
      "ci-cache",
      "fact",
      0.9,
      4,
      "The CI cache stores the database fixtures under .cache/fixtures; clear it when schemas change.",
      "ci database"
    ),
    m(
      "rate-limit",
      "fact",
      0.7,
      150,
      "The relay accepts at most 60 requests per minute per device and answers 429 with a Retry-After header.",
      "relay limits"
    ),
    m(
      "relay-deploys",
      "context",
      0.9,
      6,
      "Relay deployments are announced in the team channel one day before the request freeze.",
      "relay deploy"
    ),
    m(
      "config-format",
      "convention",
      0.6,
      400,
      "Configuration is TOML in orbit.toml; environment variables with the ORBIT_ prefix override single keys.",
      "config toml"
    ),
    m(
      "commit-format",
      "convention",
      0.9,
      8,
      "Format the commit message as an imperative summary; configuration changes get the config: prefix.",
      "git commit config"
    ),
    // Plain lookups.
    m(
      "logging",
      "convention",
      0.8,
      40,
      "Use the pino logger; never call console.log in src, the lint rule no-console fails the build.",
      "logging pino lint"
    ),
    m(
      "release-process",
      "decision",
      0.9,
      35,
      "Releases are cut from main by tagging vX.Y.Z; the tag triggers the publish workflow which pushes to npm.",
      "release npm"
    ),
    m(
      "error-handling",
      "convention",
      0.8,
      60,
      "Errors crossing the sync boundary are wrapped in SyncError with a stable code field; never throw bare strings.",
      "errors sync"
    ),
    m(
      "attachments",
      "fact",
      0.7,
      90,
      "Attachments over 25 MB are rejected by the relay; the client splits nothing and shows an error instead.",
      "attachments relay"
    ),
    m(
      "node-version",
      "fact",
      1.0,
      5,
      "The project targets Node 22; do not use APIs newer than that.",
      "node runtime"
    ),
    m(
      "code-style",
      "preference",
      1.0,
      50,
      "Prefer small pure functions and early returns; no classes unless state needs a lifecycle.",
      "style"
    ),
    m(
      "cli-commands",
      "project-structure",
      0.7,
      120,
      "CLI commands live in src/commands, one file per command, registered in src/commands/index.ts.",
      "cli layout"
    ),
    m(
      "backup",
      "decision",
      0.8,
      75,
      "Nightly backups of the relay database go to the object store bucket orbit-backups and are kept for 14 days.",
      "backup relay"
    )
  ],
  queries: [
    q("how does orbit sync talk to the relay", ["sync-transport"], "pair"),
    q("which lockfile do we commit", ["lockfile"], "pair"),
    q("how do I run the unit tests", ["test-runner"], "pair", true),
    q("what happens when two devices edit the same note", ["conflict-rule"], "stale"),
    q("which cipher encrypts the notes", ["crypto-choice"], "stale"),
    q("where is the local database stored", ["data-dir"], "stale"),
    q("what is the request limit of the relay", ["rate-limit"], "stale", true),
    q("what format is the config file", ["config-format"], "stale", true),
    q("which logger should I use", ["logging"], "plain"),
    q("how do we publish a release to npm", ["release-process"], "plain"),
    q("how should errors be thrown in the sync code", ["error-handling"], "plain"),
    q("what is the maximum attachment size", ["attachments"], "plain"),
    q("which node version do we target", ["node-version"], "plain"),
    q("what code style do you prefer", ["code-style"], "plain"),
    q("where do the cli commands live", ["cli-commands"], "plain", true),
    q("how long are relay backups kept", ["backup"], "plain", true)
  ]
};

export const TIDEWATER: PackWorkspace = {
  hash: "ws-tidewater",
  memories: [
    m(
      "scheduler-old",
      "decision",
      0.5,
      290,
      "Jobs are triggered by cron entries on the etl-01 host.",
      "scheduler cron"
    ),
    m(
      "scheduler",
      "decision",
      0.9,
      18,
      "Jobs run under Airflow; the cron entries on etl-01 were removed.",
      "scheduler airflow"
    ),
    m(
      "warehouse-old",
      "fact",
      0.5,
      310,
      "The warehouse is Postgres 12 on db-warehouse-1.",
      "warehouse postgres"
    ),
    m(
      "warehouse",
      "fact",
      0.9,
      22,
      "The warehouse is Snowflake; the Postgres warehouse was decommissioned.",
      "warehouse snowflake"
    ),
    m(
      "python-old",
      "convention",
      0.5,
      270,
      "Code targets Python 3.8 and avoids match statements.",
      "python version"
    ),
    m(
      "python",
      "convention",
      0.9,
      15,
      "Code targets Python 3.12; match statements and typing.Self are fine.",
      "python version"
    ),
    m(
      "dedupe-key",
      "decision",
      0.7,
      200,
      "Rows are deduplicated on the pair (source_id, event_ts); the last arrival wins and the loser is logged to the rejects table.",
      "dedupe rows"
    ),
    m(
      "duplicate-prs",
      "convention",
      0.9,
      3,
      "Duplicate pull requests for the same ticket are closed in favour of the oldest one.",
      "git review"
    ),
    m(
      "schema-drift",
      "convention",
      0.6,
      250,
      "A new upstream column never fails a run; it is added as nullable and reported in the schema-drift digest.",
      "schema drift"
    ),
    m(
      "digest-mail",
      "context",
      0.9,
      2,
      "Digest emails go out at 07:00 and list the column headings of each dashboard.",
      "email dashboards"
    ),
    m(
      "backfill",
      "fact",
      0.6,
      330,
      "Backfills are limited to 90 days per run; larger ranges must be split by hand to keep the warehouse locks short.",
      "backfill warehouse"
    ),
    m(
      "backfill-tickets",
      "convention",
      0.9,
      5,
      "Backfill tickets are tagged ops-backfill and get a short review within a day.",
      "tickets ops"
    ),
    m(
      "secrets",
      "convention",
      0.7,
      160,
      "Credentials come from the vault path secret/etl; nothing secret is written to the repo or to job logs.",
      "secrets vault"
    ),
    m(
      "log-retention",
      "fact",
      0.9,
      7,
      "Job logs are kept for 30 days in the log bucket and are searchable by run id.",
      "logs retention"
    ),
    m(
      "retries",
      "decision",
      0.6,
      190,
      "Network tasks retry three times with exponential backoff starting at 10 seconds; after that the task fails and pages on call.",
      "retries backoff"
    ),
    m(
      "task-names",
      "convention",
      0.9,
      9,
      "Task names follow verb_noun; network tasks are prefixed fetch_ and tasks are reviewed by two people.",
      "naming review"
    ),
    m(
      "dag-naming",
      "convention",
      0.8,
      45,
      "DAG ids are snake_case and start with the owning team, for example finance_daily_ledger.",
      "naming dag"
    ),
    m(
      "sla",
      "decision",
      0.9,
      30,
      "Every pipeline must finish by 06:00 UTC; breaches are reported in the ops channel with the run id.",
      "sla ops"
    ),
    m(
      "test-data",
      "convention",
      0.8,
      70,
      "Tests use the sample fixtures in tests/fixtures; never run tests against the real warehouse.",
      "testing fixtures"
    ),
    m(
      "pii",
      "fact",
      1.0,
      10,
      "Columns holding email addresses or phone numbers are hashed with SHA-256 and a per-column salt before loading.",
      "privacy hashing"
    ),
    m(
      "layout",
      "project-structure",
      0.7,
      100,
      "Pipeline code is under pipelines/, shared helpers under common/, and SQL templates under sql/.",
      "layout sql"
    ),
    m(
      "formatting",
      "preference",
      1.0,
      60,
      "Format with black and sort imports with isort; the pre-commit hook enforces both.",
      "formatting"
    ),
    m(
      "monitoring",
      "decision",
      0.8,
      80,
      "Metrics go to Prometheus through the pushgateway; Grafana boards live in the etl folder.",
      "metrics prometheus"
    ),
    m(
      "full-refresh",
      "fact",
      0.7,
      140,
      "A full warehouse refresh costs roughly 40 credits, so schedule it only on Sundays.",
      "refresh cost"
    )
  ],
  queries: [
    q("what triggers the nightly jobs", ["scheduler"], "pair"),
    q("which database is the warehouse", ["warehouse"], "pair"),
    q("which python version do we support", ["python"], "pair", true),
    q("how are duplicate rows handled", ["dedupe-key"], "stale"),
    q("what happens when the source adds a new column", ["schema-drift"], "stale"),
    q("how far back can a backfill go", ["backfill"], "stale"),
    q("where do credentials come from", ["secrets"], "stale", true),
    q("how many retries do network tasks get", ["retries"], "stale", true),
    q("how do I name a dag", ["dag-naming"], "plain"),
    q("when must the pipelines finish", ["sla"], "plain"),
    q("can tests use the real warehouse", ["test-data"], "plain"),
    q("how is personal data handled before loading", ["pii"], "plain"),
    q("where is the sql stored", ["layout"], "plain"),
    q("which formatter do we use", ["formatting"], "plain"),
    q("where do pipeline metrics go", ["monitoring"], "plain", true),
    q("when should a full refresh run", ["full-refresh"], "plain", true)
  ]
};
