/**
 * Where page prompts come from (`browser-pane-prompts.ts` owns the queue):
 *  - dialogs and file choosers: Playwright page events (with a listener,
 *    Playwright no longer auto-dismisses / skips them);
 *  - passkeys and dropdown lists: an init script in every frame asks the
 *    runtime through one binding and waits for the user's answer. A passkey
 *    request is then refused with `NotAllowedError` — the site falls back to
 *    its other sign-in — since headless Chromium has no authenticator UI and
 *    cannot reach the user's passkeys. A dropdown applies the chosen option
 *    and fires `input` / `change` like a real pick.
 * Dropdowns open only for the user's own clicks; an agent click on a
 * `<select>` opens nothing (the agent types into it instead).
 */

import type { BrowserContext, Frame, Page } from "playwright";

import { isRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type {
  BrowserPaneDialogType,
  BrowserPanePromptAnswer,
  BrowserPanePrompts,
  BrowserPaneSelectOption
} from "./browser-pane-prompts.js";

const BINDING = "__mokunPagePrompt";

/** Runs in every frame before the page's own scripts. */
const PAGE_PROMPT_SCRIPT = `(() => {
  const ask = (request) => window[${JSON.stringify(BINDING)}](request);
  let seq = 0;
  addEventListener("mousedown", (event) => {
    if (!event.isTrusted || event.button !== 0) return;
    const el = event.target instanceof Element ? event.target.closest("select") : null;
    if (!el || el.multiple || el.size > 1 || el.disabled) return;
    event.preventDefault();
    el.focus();
    const box = el.getBoundingClientRect();
    const options = Array.from(el.options, (option) => {
      const group = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null;
      return { label: option.label || option.text, disabled: option.disabled || Boolean(group && group.disabled), group: group ? group.label : undefined };
    });
    ask({ kind: "select", options, selected: el.selectedIndex,
      anchor: { x: box.left, y: box.top, width: box.width, height: box.height } }).then((answer) => {
      if (!answer || typeof answer.index !== "number" || answer.index === el.selectedIndex) return;
      el.selectedIndex = answer.index;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, () => {});
  }, true);
  const credentials = navigator.credentials;
  if (!credentials || !window.isSecureContext) return;
  for (const op of ["get", "create"]) {
    const original = credentials[op];
    if (typeof original !== "function") continue;
    Object.defineProperty(credentials, op, { configurable: true, writable: true, value: function (options) {
      if (!options || !options.publicKey || options.mediation === "conditional") return original.call(this, options);
      const signal = options.signal;
      const aborted = () => signal.reason || new DOMException("The operation was aborted.", "AbortError");
      if (signal && signal.aborted) return Promise.reject(aborted());
      const token = "pk-" + (++seq);
      return new Promise((resolve, reject) => {
        const refuse = () => reject(new DOMException("The operation either timed out or was not allowed.", "NotAllowedError"));
        if (signal) signal.addEventListener("abort", () => {
          ask({ kind: "withdraw", token }).catch(() => {});
          reject(aborted());
        }, { once: true });
        ask({ kind: "passkey", operation: op === "get" ? "sign_in" : "create", token }).then(refuse, refuse);
      });
    } });
  }
})();`;

export interface PagePromptHooks {
  /** The user clicked in the pane just now (dropdowns open only for them). */
  userInputRecent(): boolean;
}

function siteOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch (error) {
    noteSuppressedError("browser-pane-page-prompts.site", error, "probe");
    return url;
  }
}

/** A frame's offset in the top page's viewport (CSS px); zero for the main frame. */
async function frameOffset(frame: Frame): Promise<{ x: number; y: number }> {
  if (!frame.parentFrame()) return { x: 0, y: 0 };
  const box = await (await frame.frameElement()).boundingBox();
  return box ? { x: box.x, y: box.y } : { x: 0, y: 0 };
}

function selectOptions(value: unknown): BrowserPaneSelectOption[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((option) => ({
    label: typeof option.label === "string" ? option.label : "",
    disabled: option.disabled === true,
    ...(typeof option.group === "string" && option.group ? { group: option.group } : {})
  }));
}

function finite(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** The binding + init script for a pane context (every tab, every frame). */
export async function installPagePrompts(
  context: BrowserContext,
  prompts: BrowserPanePrompts,
  hooks: PagePromptHooks
): Promise<void> {
  await context.exposeBinding(BINDING, async ({ page, frame }, request: unknown) => {
    if (!isRecord(request)) return null;
    const site = siteOf(frame.url());
    const token = typeof request.token === "string" ? request.token : undefined;
    if (request.kind === "withdraw") {
      if (token) prompts.withdraw(page, token);
      return null;
    }
    if (request.kind === "select" && !hooks.userInputRecent()) return null;
    const offset = request.kind === "select" ? await frameOffset(frame) : { x: 0, y: 0 };
    return new Promise<BrowserPanePromptAnswer>((resolve) => {
      const settle = (answer: BrowserPanePromptAnswer): Promise<void> => {
        resolve(answer);
        return Promise.resolve();
      };
      if (request.kind === "passkey") {
        const operation = request.operation === "create" ? "create" : "sign_in";
        prompts.open(page, { kind: "passkey", site, operation }, settle, token);
        return;
      }
      if (request.kind !== "select") {
        resolve({ accept: false });
        return;
      }
      const anchor = isRecord(request.anchor) ? request.anchor : {};
      prompts.open(
        page,
        {
          kind: "select",
          site,
          options: selectOptions(request.options),
          selected: finite(request.selected),
          anchor: {
            x: finite(anchor.x) + offset.x,
            y: finite(anchor.y) + offset.y,
            width: finite(anchor.width),
            height: finite(anchor.height)
          }
        },
        settle
      );
    });
  });
  await context.addInitScript(PAGE_PROMPT_SCRIPT);
}

function dialogType(type: string): BrowserPaneDialogType {
  return type === "confirm" || type === "prompt" || type === "beforeunload" ? type : "alert";
}

/** Dialogs and file choosers of one tab; its prompts end with its document. */
export function watchPagePrompts(page: Page, prompts: BrowserPanePrompts): void {
  page.on("dialog", (dialog) => {
    const type = dialogType(dialog.type());
    prompts.open(
      page,
      {
        kind: "dialog",
        site: siteOf(page.url()),
        dialog: type,
        message: dialog.message(),
        ...(type === "prompt" ? { defaultValue: dialog.defaultValue() } : {})
      },
      async (answer) => {
        if (answer.accept) await dialog.accept(answer.value ?? dialog.defaultValue());
        else await dialog.dismiss();
      }
    );
  });
  page.on("filechooser", (chooser) => {
    void (async () => {
      const accept = await chooser
        .element()
        .getAttribute("accept")
        .catch((error: unknown) => {
          noteSuppressedError("browser-pane-page-prompts.watchPagePrompts", error, "probe");
          return null;
        });
      prompts.open(
        page,
        {
          kind: "file",
          site: siteOf(page.url()),
          multiple: chooser.isMultiple(),
          ...(accept ? { accept } : {})
        },
        async (answer) => {
          if (answer.accept && answer.files?.length) await chooser.setFiles(answer.files);
        }
      );
    })();
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) {
      prompts.dropPage(page, { keepDialogs: true, navigatedTo: frame.url() });
    }
  });
  page.on("close", () => prompts.dropPage(page));
}
