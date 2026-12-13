import { renderDeadline, withRenderPage } from "../../tools/browser-verify/render-page.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * The components of a bundle rendered in the one headless render page: the
 * bundle, its stylesheet and the codebase's token sheets are served from
 * memory at a reserved address, so the page is offline — every other request is
 * aborted, nothing leaves the machine and no file is read. Each component is
 * mounted with sample props (a fresh React root per variant, an error caught by
 * a boundary, never thrown); its markup is what the browser built, and the
 * stage with all its variants is photographed once.
 */

const HOST = "https://components.mokun.invalid/";
/**
 * Width of the render page: a component laid out as in a narrow desktop column, wide enough to show a few variants side by side.
 * @provenance design
 */
const STAGE_WIDTH = 960;

export interface RenderRequest {
  key: string;
  variants: Array<{ label: string | null; props: Record<string, unknown> }>;
}

export interface RenderedVariant {
  label: string | null;
  html: string;
}

export interface RenderedComponent {
  /** The variants that rendered; empty when the default one did not. */
  variants: RenderedVariant[];
  error?: string;
  picture?: Uint8Array;
}

export interface RenderInput {
  namespace: string;
  js: string;
  css: string;
  /** Stylesheets the codebase's pages load before the components' own (token sheets). */
  contextCss: string;
  requests: readonly RenderRequest[];
}

const pageHtml = (): string =>
  `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="context.css"><link rel="stylesheet" href="bundle.css">` +
  `<body style="margin:0;background:#fff"><div id="stage" style="display:flex;flex-wrap:wrap;gap:16px;padding:16px;align-items:flex-start"></div>` +
  `<script>window.process={env:{NODE_ENV:"production"}}</script><script src="bundle.js"></script>`;

/** Plain-JS page function: transpiler helpers would be missing in the page. */
const RENDER_SCRIPT = `(async (job) => {
  const api = window[job.namespace];
  const stage = document.getElementById("stage");
  stage.replaceChildren();
  const out = [];
  let error = null;
  for (const variant of job.variants) {
    const holder = document.createElement("div");
    stage.appendChild(holder);
    const result = api.mount(holder, job.key, variant.props);
    if (!result.ok) {
      holder.remove();
      if (out.length === 0) { error = result.error; break; }
      continue;
    }
    out.push({ label: variant.label, html: holder.innerHTML });
  }
  await new Promise((done) => requestAnimationFrame(() => done(true)));
  return { variants: out, error };
})`;

/**
 * Every request rendered, in order; null when no browser is available. A
 * component that does not render is returned with `error`.
 */
export async function renderComponents(
  input: RenderInput
): Promise<Map<string, RenderedComponent> | null> {
  const files = new Map<string, { body: string; type: string }>([
    [`${HOST}index.html`, { body: pageHtml(), type: "text/html" }],
    [`${HOST}bundle.js`, { body: input.js, type: "text/javascript" }],
    [`${HOST}bundle.css`, { body: input.css, type: "text/css" }],
    [`${HOST}context.css`, { body: input.contextCss, type: "text/css" }]
  ]);
  return withRenderPage(
    {
      javaScript: true,
      width: STAGE_WIDTH,
      height: 640,
      assets: (url) => {
        const file = files.get(url.split(/[?#]/)[0]!);
        return file ? { body: Buffer.from(file.body), contentType: file.type } : null;
      },
      learn: renderDeadline("design-components", 120_000)
    },
    async (page) => {
      await page.goto(`${HOST}index.html`, { waitUntil: "load" });
      const out = new Map<string, RenderedComponent>();
      for (const request of input.requests) {
        try {
          const rendered = await page.evaluate<{
            variants: RenderedVariant[];
            error: string | null;
          }>(`(${RENDER_SCRIPT})(${JSON.stringify({ namespace: input.namespace, ...request })})`);
          const picture =
            rendered.variants.length > 0
              ? new Uint8Array(await page.locator("#stage").screenshot({ type: "png" }))
              : undefined;
          out.set(request.key, {
            variants: rendered.variants,
            ...(rendered.error ? { error: rendered.error } : {}),
            ...(picture ? { picture } : {})
          });
        } catch (error) {
          noteSuppressedError("design-code-components.render", error, "best-effort");
          out.set(request.key, { variants: [], error: "the page could not render it" });
        }
      }
      return out;
    }
  );
}
