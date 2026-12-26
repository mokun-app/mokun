import { execFileLearned } from "../../../platform/learned-exec.js";
import { buildUserToolEnv } from "../../../platform/user-tool-env.js";
import { hostSpawnCwd } from "../../../platform/host-spawn-cwd.js";
import { currentHopAdmission } from "../../../utils/tool-call-context.js";
import { admitEngineUrl } from "../../web/web-search-ssrf.js";
import { opClass } from "../../../utils/learned-deadline.js";
import { extractRecordsFromMarkdown, type WebCollectRecord } from "./web-collect-records.js";
import { progressHostLabel, reportToolProgress } from "../../../display-catalog/tool-progress.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { truncate } from "../../../utils/text-utils.js";
import { unknownErrorMessage, noteSuppressedError } from "../../../utils/unknown-error.js";

/**
 * Prior and floor of the learned `fetch:crawl4ai` deadline: a deep-scroll crawl on a cold Python start.
 * @provenance prior
 */
const WEB_COLLECT_CRAWL_TIMEOUT_MS = 180_000;
/**
 * Safety cap: what a hung crawl may cost, however often it timed out before.
 * @provenance cap
 */
const WEB_COLLECT_CRAWL_CEILING_MS = 300_000;
const WEB_COLLECT_MAX_MARKDOWN_CHARS = 240_000; // @provenance cap

/**
 * `python -I` would also hide the user site where `pip install --user` puts
 * crawl4ai, so the spawn keeps the user site and instead drops every
 * `PYTHON*` variable (path, startup file, home, user base) it could inherit.
 */
function withoutPythonInterpreterEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean = { ...env };
  for (const key of Object.keys(clean)) if (/^PYTHON/i.test(key)) delete clean[key];
  return clean;
}

function parseJsonFromProcessOutput(stdout: string): Record<string, unknown> | null {
  const lines = stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines.reverse()) {
    if (!line.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(line) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch (error) {
      noteSuppressedError("web-crawl4ai.parseJsonFromProcessOutput", error, "probe");
      continue;
    }
  }
  return null;
}

/** The Python program that renders one page with Crawl4AI and prints one JSON line. */
function crawl4AiScript(deep: boolean): string {
  const deepConfigArgs = deep
    ? String.raw`, page_timeout=60000, delay_before_return_html=2.0, js_code=[
                "await (async () => { for (let i = 0; i < 24; i++) { window.scrollTo({ top: document.body.scrollHeight, left: 0, behavior: \"instant\" }); await new Promise(r => setTimeout(r, 700)); } })();"
            ]`
    : "";
  return String.raw`
import asyncio, json, sys

async def main():
    url = sys.argv[1]
    try:
        from crawl4ai import AsyncWebCrawler
    except Exception as exc:
        print(json.dumps({"ok": False, "error": "crawl4ai_not_installed: " + str(exc)}))
        return

    async def run_simple():
        async with AsyncWebCrawler() as crawler:
            return await crawler.arun(url=url)

    try:
        result = None
        try:
            from crawl4ai import CrawlerRunConfig
            config = CrawlerRunConfig(scan_full_page=True, scroll_delay=0.2${deepConfigArgs})
            async with AsyncWebCrawler() as crawler:
                result = await crawler.arun(url=url, config=config)
        except Exception:
            result = await run_simple()

        md_val = getattr(result, "markdown", "")
        if isinstance(md_val, str):
            markdown = md_val
        elif hasattr(md_val, "fit_markdown"):
            markdown = getattr(md_val, "fit_markdown", "") or getattr(md_val, "raw_markdown", "")
        elif isinstance(md_val, dict):
            markdown = md_val.get("fit_markdown", "") or md_val.get("raw_markdown", "")
        else:
            markdown = str(md_val) if md_val else ""
            
        if not markdown:
            markdown = getattr(result, "fit_markdown", "") or ""
            
        html = getattr(result, "html", "") or ""
        links = getattr(result, "links", None)
        print(json.dumps({
            "ok": True,
            "markdown": markdown,
            "html_chars": len(html),
            "links": links if isinstance(links, dict) else None
        }))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))

asyncio.run(main())
`;
}

/** `PATH` for the interpreter spawn: the usual Python install places before the inherited one. */
function pythonSearchPath(): string {
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  return [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    home ? `${home}/.local/bin` : "",
    home ? `${home}/.pyenv/shims` : "",
    "/usr/bin",
    "/bin",
    process.env.PATH ?? ""
  ]
    .filter(Boolean)
    .join(":");
}

/** Run the script with the first Python found; null when there is none. */
async function runCrawlScript(
  script: string,
  url: string,
  extraPath: string
): Promise<{ markdown: string; error?: string } | null> {
  const commands = ["python3", "python"];
  for (const command of commands) {
    try {
      const { stdout } = await execFileLearned(
        command,
        ["-c", script, url],
        {
          maxBuffer: 12 * 1024 * 1024,
          cwd: hostSpawnCwd(),
          env: withoutPythonInterpreterEnv(buildUserToolEnv({ PATH: extraPath }))
        },
        {
          key: opClass("fetch", "crawl4ai"),
          priorMs: WEB_COLLECT_CRAWL_TIMEOUT_MS,
          ceilingMs: WEB_COLLECT_CRAWL_CEILING_MS
        }
      );
      const parsed = parseJsonFromProcessOutput(stdout);
      if (!parsed) return { markdown: "", error: "Crawl4AI returned non-JSON output." };
      if (parsed.ok === true && typeof parsed.markdown === "string") {
        return { markdown: parsed.markdown.slice(0, WEB_COLLECT_MAX_MARKDOWN_CHARS) };
      }
      return {
        markdown: "",
        error: typeof parsed.error === "string" ? parsed.error : "Crawl4AI failed."
      };
    } catch (error) {
      const code =
        typeof (error as { code?: unknown }).code === "string"
          ? (error as { code: string }).code
          : "";
      if (code === "ENOENT") continue;
      return {
        markdown: "",
        error: truncate(unknownErrorMessage(error), 400, "")
      };
    }
  }
  return null;
}

export async function runCrawl4Ai(
  url: string,
  options: { deep?: boolean } = {}
): Promise<{ markdown: string; error?: string } | null> {
  // Deep mode adds an explicit scroll loop (for infinite feeds / lazy-loaded
  // grids) and a longer render budget. It is used by the dynamic-collection
  // escalation so chat can recover client-side pages WITHOUT a browser MCP.
  const deep = options.deep === true;
  const refusal = await admitEngineUrl(url, currentHopAdmission());
  if (refusal !== undefined) return { markdown: "", error: `Page not rendered: ${refusal}` };
  reportToolProgress({
    activity: phrase("progress.rendering_in_browser", { host: progressHostLabel(url) })
  });
  const script = crawl4AiScript(deep);
  const extraPath = pythonSearchPath();
  return runCrawlScript(script, url, extraPath);
}

/**
 * Browser-rendered collection powered by Crawl4AI's own headless engine (deep
 * scroll + JS). This is the dynamic-collection fallback that works WITHOUT a
 * Playwright/browser MCP, so chat mode can recover client-side / infinite-scroll
 * pages that the first static pass under-collected. Returns null when Crawl4AI
 * is unavailable so the caller can fall back to an MCP browser or guide install.
 */
export async function runCrawl4AiDeepCollect(
  url: string,
  maxItems: number
): Promise<{ records: WebCollectRecord[]; markdown: string } | null> {
  const crawled = await runCrawl4Ai(url, { deep: true });
  if (!crawled || !crawled.markdown) return null;
  const markdown = crawled.markdown.slice(0, WEB_COLLECT_MAX_MARKDOWN_CHARS);
  const records = extractRecordsFromMarkdown(markdown, url, Math.max(1, maxItems)).map(
    (record, index) => ({ ...record, id: `${index + 1}` })
  );
  return { records, markdown };
}
