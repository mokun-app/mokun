/** The invented nightly ETL workspace (English) of the memory-recall pack (`packs-memory-recall.ts`). Every project, host and number is fictional. */

import { m, q, type PackWorkspace } from "./packs-memory-recall-types.js";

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
