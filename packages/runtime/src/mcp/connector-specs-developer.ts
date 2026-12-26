/** Developer services: code, deploy, cloud, databases, observability, search and scraping. Listed after the work and business apps (`connector-catalog-specs.ts`). */

import type { RemoteSpec } from "./connector-catalog-specs.js";

export const DEVELOPER_CONNECTORS: readonly RemoteSpec[] = [
  {
    id: "gitlab",
    name: "gitlab",
    title: "GitLab",
    subtitle: "Issues, merge requests, and CI",
    vendor: "GitLab",
    url: "https://gitlab.com/api/v4/mcp",
    systemImage: "chevron.left.forwardslash.chevron.right",
    docsUrl: "https://docs.gitlab.com/user/model_context_protocol/mcp_server/"
  },
  {
    id: "sentry",
    name: "sentry",
    title: "Sentry",
    subtitle: "Errors, traces, and releases",
    vendor: "Sentry",
    url: "https://mcp.sentry.dev/mcp",
    systemImage: "ant.circle",
    docsUrl: "https://docs.sentry.io/product/sentry-mcp/"
  },
  {
    id: "neon",
    name: "neon",
    title: "Neon",
    subtitle: "Postgres projects and queries",
    vendor: "Neon",
    url: "https://mcp.neon.tech/mcp",
    systemImage: "cylinder.split.1x2",
    docsUrl: "https://neon.com/docs/ai/neon-mcp-server"
  },
  {
    id: "supabase",
    name: "supabase",
    title: "Supabase",
    subtitle: "Projects, database, and auth",
    vendor: "Supabase",
    url: "https://mcp.supabase.com/mcp",
    systemImage: "cylinder.split.1x2",
    docsUrl: "https://supabase.com/docs/guides/getting-started/mcp"
  },
  {
    id: "prisma",
    name: "prisma",
    title: "Prisma",
    subtitle: "Postgres projects and queries",
    vendor: "Prisma",
    url: "https://mcp.prisma.io/mcp",
    systemImage: "cylinder.split.1x2",
    docsUrl: "https://www.prisma.io/docs/ai/tools/mcp-server"
  },
  {
    id: "vercel",
    name: "vercel",
    title: "Vercel",
    subtitle: "Projects, deployments, and logs",
    vendor: "Vercel",
    url: "https://mcp.vercel.com",
    systemImage: "triangle",
    docsUrl: "https://vercel.com/docs/mcp"
  },
  {
    id: "netlify",
    name: "netlify",
    title: "Netlify",
    subtitle: "Sites, deploys, and builds",
    vendor: "Netlify",
    url: "https://netlify-mcp.netlify.app/mcp",
    systemImage: "triangle",
    docsUrl: "https://docs.netlify.com/build/build-with-ai/netlify-mcp-server/"
  },
  {
    id: "railway",
    name: "railway",
    title: "Railway",
    subtitle: "Services, deploys, and logs",
    vendor: "Railway",
    url: "https://mcp.railway.com",
    systemImage: "tram.fill",
    docsUrl: "https://docs.railway.com/ai/remote-mcp-server"
  },
  {
    id: "cloudflare",
    name: "cloudflare",
    title: "Cloudflare",
    subtitle: "Workers, KV, D1, and bindings",
    vendor: "Cloudflare",
    url: "https://mcp.cloudflare.com/mcp",
    systemImage: "cloud",
    docsUrl:
      "https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/"
  },
  {
    id: "huggingface",
    name: "huggingface",
    title: "Hugging Face",
    subtitle: "Hub models, datasets, and Spaces",
    vendor: "Hugging Face",
    url: "https://huggingface.co/mcp?login",
    systemImage: "face.smiling",
    docsUrl: "https://huggingface.co/docs/hub/en/agents-mcp"
  },
  {
    id: "datadog",
    name: "datadog",
    title: "Datadog",
    subtitle: "Metrics, logs, and monitors",
    vendor: "Datadog",
    url: "https://mcp.datadoghq.com/v1/mcp",
    systemImage: "chart.xyaxis.line",
    docsUrl: "https://docs.datadoghq.com/bits_ai/mcp_server/"
  },
  {
    id: "buildkite",
    name: "buildkite",
    title: "Buildkite",
    subtitle: "Pipelines, builds, and agents",
    vendor: "Buildkite",
    url: "https://mcp.buildkite.com/mcp",
    systemImage: "hammer",
    docsUrl: "https://buildkite.com/docs/apis/mcp-server"
  },
  {
    id: "posthog",
    name: "posthog",
    title: "PostHog",
    subtitle: "Product analytics, flags, and insights",
    vendor: "PostHog",
    url: "https://mcp.posthog.com/mcp",
    systemImage: "chart.bar",
    docsUrl: "https://posthog.com/docs/model-context-protocol"
  },
  {
    id: "grafana",
    name: "grafana",
    title: "Grafana Cloud",
    subtitle: "Metrics, logs, dashboards, and alerts",
    vendor: "Grafana Labs",
    url: "https://mcp.grafana.com/mcp",
    systemImage: "chart.xyaxis.line",
    docsUrl: "https://grafana.com/docs/grafana-cloud/ai-tools/mcp-servers/cloud-mcp/"
  },
  {
    id: "newrelic",
    name: "newrelic",
    title: "New Relic",
    subtitle: "Observability data and alerts",
    vendor: "New Relic",
    url: "https://mcp.newrelic.com/mcp/",
    systemImage: "chart.xyaxis.line",
    docsUrl: "https://docs.newrelic.com/docs/agentic-ai/mcp/setup/"
  },
  {
    id: "honeycomb",
    name: "honeycomb",
    title: "Honeycomb",
    subtitle: "Traces, queries, and SLOs",
    vendor: "Honeycomb",
    url: "https://mcp.honeycomb.io/mcp",
    systemImage: "chart.xyaxis.line",
    docsUrl: "https://docs.honeycomb.io/integrations/mcp/configuration-guide"
  },
  {
    id: "incidentio",
    name: "incidentio",
    title: "incident.io",
    subtitle: "Incidents, alerts, and on-call",
    vendor: "incident.io",
    url: "https://mcp.incident.io/mcp",
    systemImage: "exclamationmark.triangle",
    docsUrl: "https://docs.incident.io/ai/remote-mcp"
  },
  {
    id: "launchdarkly",
    name: "launchdarkly",
    title: "LaunchDarkly",
    subtitle: "Feature flags and experiments",
    vendor: "LaunchDarkly",
    url: "https://mcp.launchdarkly.com/mcp/launchdarkly",
    systemImage: "flag",
    docsUrl: "https://launchdarkly.com/docs/home/getting-started/mcp"
  },
  {
    id: "postman",
    name: "postman",
    title: "Postman",
    subtitle: "Collections, APIs, and workspaces",
    vendor: "Postman",
    url: "https://mcp.postman.com/minimal",
    systemImage: "paperplane",
    docsUrl: "https://learning.postman.com/docs/developer/postman-api/postman-mcp-server/"
  },
  {
    id: "aws",
    name: "aws",
    title: "AWS",
    subtitle: "AWS APIs, docs, and resources",
    vendor: "Amazon Web Services",
    url: "https://aws-mcp.us-east-1.api.aws/mcp?oauth=initialize",
    systemImage: "cloud",
    docsUrl: "https://docs.aws.amazon.com/agent-toolkit/latest/userguide/oauth-authentication.html"
  },
  {
    id: "digitalocean",
    name: "digitalocean",
    title: "DigitalOcean",
    subtitle: "App Platform apps and deployments",
    vendor: "DigitalOcean",
    url: "https://apps.mcp.digitalocean.com/mcp",
    systemImage: "cloud",
    docsUrl: "https://docs.digitalocean.com/reference/mcp/configure-mcp/"
  },
  {
    id: "pulumi",
    name: "pulumi",
    title: "Pulumi",
    subtitle: "Stacks, resources, and deployments",
    vendor: "Pulumi",
    url: "https://mcp.ai.pulumi.com/mcp",
    systemImage: "server.rack",
    docsUrl: "https://www.pulumi.com/docs/ai/mcp-server/"
  },
  {
    id: "planetscale",
    name: "planetscale",
    title: "PlanetScale",
    subtitle: "Databases, branches, and queries",
    vendor: "PlanetScale",
    url: "https://mcp.pscale.dev/mcp/planetscale",
    systemImage: "cylinder.split.1x2",
    docsUrl: "https://planetscale.com/docs/connect/mcp"
  },
  {
    id: "clickhouse",
    name: "clickhouse",
    title: "ClickHouse",
    subtitle: "ClickHouse Cloud services and queries",
    vendor: "ClickHouse",
    url: "https://mcp.clickhouse.cloud/mcp",
    systemImage: "cylinder.split.1x2",
    docsUrl: "https://clickhouse.com/docs/products/cloud/features/ai-ml/mcp/remote-mcp"
  },
  {
    id: "motherduck",
    name: "motherduck",
    title: "MotherDuck",
    subtitle: "DuckDB databases and SQL",
    vendor: "MotherDuck",
    url: "https://api.motherduck.com/mcp",
    systemImage: "cylinder.split.1x2",
    docsUrl: "https://motherduck.com/docs/sql-reference/mcp/"
  },
  {
    id: "hex",
    name: "hex",
    title: "Hex",
    subtitle: "Projects and data questions",
    vendor: "Hex",
    url: "https://app.hex.tech/mcp",
    systemImage: "chart.bar.doc.horizontal",
    docsUrl: "https://learn.hex.tech/docs/api-integrations/mcp-server"
  },
  {
    id: "exa",
    name: "exa",
    title: "Exa",
    subtitle: "Web and code search",
    vendor: "Exa",
    url: "https://mcp.exa.ai/mcp?login",
    systemImage: "magnifyingglass",
    docsUrl: "https://docs.exa.ai/reference/exa-mcp"
  },
  {
    id: "tavily",
    name: "tavily",
    title: "Tavily",
    subtitle: "Web search, extract, and crawl",
    vendor: "Tavily",
    url: "https://mcp.tavily.com/mcp/",
    systemImage: "magnifyingglass",
    docsUrl: "https://docs.tavily.com/documentation/mcp"
  },
  {
    id: "firecrawl",
    name: "firecrawl",
    title: "Firecrawl",
    subtitle: "Web search, scrape, and crawl",
    vendor: "Firecrawl",
    url: "https://mcp.firecrawl.dev/v2/mcp-oauth",
    systemImage: "flame",
    docsUrl: "https://docs.firecrawl.dev/mcp-server"
  },
  {
    id: "apify",
    name: "apify",
    title: "Apify",
    subtitle: "Actors, web scraping, and datasets",
    vendor: "Apify",
    url: "https://mcp.apify.com",
    systemImage: "ant",
    docsUrl: "https://docs.apify.com/platform/integrations/mcp"
  },
  {
    id: "mapbox",
    name: "mapbox",
    title: "Mapbox",
    subtitle: "Maps, geocoding, and directions",
    vendor: "Mapbox",
    url: "https://mcp.mapbox.com/mcp",
    systemImage: "map",
    docsUrl: "https://docs.mapbox.com/location-ai/mcp-servers/mcp-server/"
  }
];
