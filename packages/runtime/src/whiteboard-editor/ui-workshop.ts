/**
 * Workshop chrome: timer, dot-voting results, presentation navigation,
 * minimap, starter templates on an empty board, toasts, and the merge banner.
 */

import { boardBounds } from "../whiteboard/whiteboard-bounds.js";
import { boardIsEmpty, ownedElements } from "../whiteboard/whiteboard-owners.js";
import type { Actions } from "./actions.js";
import { TEMPLATES, voteRanking } from "./commands-board.js";
import type { EditorContext } from "./context.js";
import { clear, h } from "./dom.js";
import { iconButton } from "./ui-kit.js";

/**
 * Cadence at which the running timer's readout is redrawn: a quarter second keeps the displayed
 * second from lagging the clock by a visible amount.
 * @provenance design
 */
const TIMER_REDRAW_INTERVAL_MS = 250;
/**
 * How long a toast stays on screen before it hides.
 * @provenance design
 */
const TOAST_VISIBLE_MS = 2600;

export class WorkshopUI {
  private readonly timer = h("div", { class: "wb-surface wb-timer" });
  private readonly voting = h("div", {
    class: "wb-surface wb-panel",
    style: { left: "74px", top: "14px", width: "280px" }
  });
  private readonly nav = h("div", { class: "wb-surface wb-present-nav" });
  private readonly minimap = h("div", { class: "wb-surface wb-minimap" });
  private readonly canvas = document.createElement("canvas");
  private readonly empty = h("div", { class: "wb-surface wb-empty wb-edit-only" });
  private readonly toast = h("div", { class: "wb-surface wb-toast" });
  private readonly banner = h("div", { class: "wb-surface wb-banner" });
  private tick = 0;
  private toastTimer = 0;
  private lastToast = 0;
  private beeped = false;
  private readonly signatures = new Map<string, string>();

  private changed(section: string, signature: unknown): boolean {
    const key = JSON.stringify(signature);
    if (this.signatures.get(section) === key) return false;
    this.signatures.set(section, key);
    return true;
  }

  constructor(
    private readonly context: EditorContext,
    private readonly actions: Actions
  ) {
    this.minimap.append(this.canvas);
    this.minimap.addEventListener("pointerdown", (event) => this.navigateMinimap(event));
    for (const node of [
      this.timer,
      this.voting,
      this.nav,
      this.minimap,
      this.empty,
      this.toast,
      this.banner
    ]) {
      node.style.display = "none";
      context.layers.chrome.append(node);
    }
    this.nav.classList.add("wb-present-nav");
  }

  private get state() {
    return this.context.store.state;
  }

  /** The editor is gone: a running timer stops ticking. */
  dispose(): void {
    window.clearInterval(this.tick);
  }

  render(): void {
    this.renderTimer();
    this.renderVoting();
    this.renderNav();
    this.renderMinimap();
    this.renderEmpty();
    this.renderToast();
    this.renderBanner();
  }

  // MARK: timer

  private renderTimer(): void {
    const timer = this.state.timer;
    if (!this.changed("timer", timer ?? null)) return;
    window.clearInterval(this.tick);
    if (!timer) {
      this.timer.style.display = "none";
      this.beeped = false;
      return;
    }
    const update = () => {
      const left = Math.max(0, timer.endsAt - Date.now());
      const minutes = Math.floor(left / 60_000);
      const seconds = Math.floor((left % 60_000) / 1000);
      label.textContent = `${minutes}:${String(seconds).padStart(2, "0")}`;
      this.timer.classList.toggle("is-done", left === 0);
      if (left === 0) {
        window.clearInterval(this.tick);
        if (!this.beeped) {
          this.beeped = true;
          beep();
        }
      }
    };
    clear(this.timer);
    const label = h("span");
    this.timer.append(
      label,
      iconButton("close", "Stop timer", () => this.actions.stopTimer(), { small: true })
    );
    this.timer.style.display = "flex";
    update();
    this.tick = window.setInterval(update, TIMER_REDRAW_INTERVAL_MS);
  }

  // MARK: voting

  private renderVoting(): void {
    const state = this.state;
    if (
      !this.changed("voting", [
        state.voting,
        state.presenting,
        state.spec.votes ?? {},
        state.voting ? state.spec.frames : 0
      ])
    )
      return;
    if (!state.voting || state.presenting !== undefined) {
      this.voting.style.display = "none";
      return;
    }
    this.voting.style.display = "flex";
    clear(this.voting);
    const ranking = voteRanking(state.spec);
    this.voting.append(
      h(
        "div",
        { class: "wb-panel-head" },
        h("span", { text: "Dot voting" }),
        h("span", { style: { flex: "1" } }),
        iconButton("close", "End voting", () => this.actions.toggleVoting(), { small: true })
      )
    );
    const body = h(
      "div",
      { class: "wb-panel-body" },
      h("div", {
        class: "wb-hint",
        text: "Click a sticky or item to vote. Alt-click removes a vote."
      })
    );
    for (const entry of ranking.slice(0, 10)) {
      body.append(
        h(
          "div",
          { class: "wb-row", on: { click: () => this.actions.select([entry.id]) } },
          h("div", {
            class: "wb-row-badge",
            text: String(entry.votes),
            style: { background: "#2f6fde" }
          }),
          h(
            "div",
            { class: "wb-row-main" },
            h("div", { class: "wb-row-text", text: entry.label || "Item" })
          )
        )
      );
    }
    this.voting.append(body);
    const foot = h("div", { class: "wb-panel-foot" });
    if (this.context.host.canSendToChat && ranking.length > 0) {
      foot.append(
        h("button", {
          class: "wb-primary",
          attrs: { type: "button" },
          text: "Send results to Mokun",
          on: { click: () => void this.sendResults() }
        })
      );
    }
    if (ranking.length > 0)
      foot.append(
        h("button", {
          class: "wb-text-btn",
          attrs: { type: "button" },
          text: "Clear votes",
          on: { click: () => this.actions.clearVotes() }
        })
      );
    if (foot.childElementCount > 0) this.voting.append(foot);
  }

  private async sendResults(): Promise<void> {
    const ranking = voteRanking(this.state.spec);
    const lines = ranking.map(
      (entry, index) =>
        `${index + 1}. ${entry.label || entry.id} (${entry.id}) — ${entry.votes} vote${entry.votes === 1 ? "" : "s"}`
    );
    const ok = await this.context.host.sendToChat?.(
      `Dot-voting results on the whiteboard "${this.state.spec.title}":\n${lines.join("\n")}`
    );
    this.context.store.toast(ok ? "Voting results sent to Mokun" : "Could not send the results");
  }

  // MARK: presentation

  private renderNav(): void {
    const index = this.state.presenting;
    if (
      !this.changed("nav", [
        index,
        index === undefined ? 0 : this.state.spec.frames.map((frame) => [frame.name, frame.hidden])
      ])
    )
      return;
    if (index === undefined) {
      this.nav.style.display = "none";
      this.context.layers.root.removeAttribute("data-presenting");
      return;
    }
    this.context.layers.root.setAttribute("data-presenting", "");
    const frames = this.state.spec.frames.filter((frame) => !frame.hidden);
    clear(this.nav);
    this.nav.append(
      iconButton("chevronLeft", "Previous (←)", () => this.actions.present(index - 1), {
        disabled: index === 0
      }),
      h("span", { text: `${frames[index]?.name ?? ""} · ${index + 1}/${frames.length}` }),
      iconButton("chevronRight", "Next (→)", () => this.actions.present(index + 1), {
        disabled: index >= frames.length - 1
      }),
      iconButton("close", "Stop presenting (Esc)", () => this.actions.stopPresenting())
    );
    this.nav.style.display = "flex";
  }

  // MARK: minimap

  renderMinimap(): void {
    const state = this.state;
    if (!state.panels.minimap || state.presenting !== undefined) {
      this.minimap.style.display = "none";
      return;
    }
    this.minimap.style.display = "block";
    const bounds = boardBounds(state.spec);
    const ratio = window.devicePixelRatio || 1;
    const width = 200;
    const height = 140;
    this.canvas.width = width * ratio;
    this.canvas.height = height * ratio;
    const g = this.canvas.getContext("2d");
    if (!g || !bounds) return;
    g.scale(ratio, ratio);
    g.fillStyle = state.spec.board.color;
    g.fillRect(0, 0, width, height);
    const view = this.context.viewportRect();
    const camera = state.camera;
    const visible = {
      x: -camera.x / camera.zoom,
      y: -camera.y / camera.zoom,
      width: view.width / camera.zoom,
      height: view.height / camera.zoom
    };
    const minX = Math.min(bounds.x, visible.x);
    const minY = Math.min(bounds.y, visible.y);
    const maxX = Math.max(bounds.x + bounds.width, visible.x + visible.width);
    const maxY = Math.max(bounds.y + bounds.height, visible.y + visible.height);
    const scale = Math.min((width - 16) / (maxX - minX), (height - 16) / (maxY - minY));
    const map = (x: number, y: number) => ({
      x: 8 + (x - minX) * scale,
      y: 8 + (y - minY) * scale
    });
    for (const frame of state.spec.frames) {
      if (frame.hidden) continue;
      const at = map(frame.box.x, frame.box.y);
      g.fillStyle = "#ffffff";
      g.strokeStyle = "rgba(90,62,40,.25)";
      g.fillRect(at.x, at.y, frame.box.width * scale, frame.box.height * scale);
      g.strokeRect(at.x, at.y, frame.box.width * scale, frame.box.height * scale);
    }
    // Stickies (framed and free) as colored dots of paper.
    for (const { owner, element } of ownedElements(state.spec, { visibleOnly: true })) {
      if (element.kind !== "sticky") continue;
      g.fillStyle = element.color;
      const e = map(owner.box.x + element.box.x, owner.box.y + element.box.y);
      g.fillRect(
        e.x,
        e.y,
        Math.max(1, element.box.width * scale),
        Math.max(1, element.box.height * scale)
      );
    }
    const v = map(visible.x, visible.y);
    g.strokeStyle =
      getComputedStyle(this.context.layers.root).getPropertyValue("--accent").trim() || "#c27a36";
    g.lineWidth = 2;
    g.strokeRect(v.x, v.y, visible.width * scale, visible.height * scale);
    this.minimap.dataset.scale = String(scale);
    this.minimap.dataset.minX = String(minX);
    this.minimap.dataset.minY = String(minY);
  }

  private navigateMinimap(event: PointerEvent): void {
    event.stopPropagation();
    const rect = this.minimap.getBoundingClientRect();
    const scale = Number(this.minimap.dataset.scale);
    if (!scale) return;
    const boardX = Number(this.minimap.dataset.minX) + (event.clientX - rect.left - 8) / scale;
    const boardY = Number(this.minimap.dataset.minY) + (event.clientY - rect.top - 8) / scale;
    const view = this.context.viewportRect();
    const zoom = this.state.camera.zoom;
    this.context.animateCamera({
      zoom,
      x: view.width / 2 - boardX * zoom,
      y: view.height / 2 - boardY * zoom
    });
  }

  // MARK: empty board

  private renderEmpty(): void {
    const state = this.state;
    const empty = boardIsEmpty(state.spec);
    if (!this.changed("empty", [empty, state.readOnly])) return;
    if (!empty || state.readOnly) {
      this.empty.style.display = "none";
      return;
    }
    this.empty.style.display = "block";
    clear(this.empty);
    const grid = h("div", { class: "wb-templates" });
    for (const template of TEMPLATES) {
      grid.append(
        h(
          "button",
          {
            class: "wb-template",
            attrs: { type: "button" },
            on: { click: () => this.actions.applyTemplate(template.id) }
          },
          h("b", { text: template.name }),
          h("span", { class: "wb-hint", text: template.description })
        )
      );
    }
    this.empty.append(
      h("h2", { text: "Start your board" }),
      h("div", {
        class: "wb-hint",
        text: "Pick a template, or double-click anywhere to drop a sticky note. Mokun can fill the board too."
      }),
      grid
    );
  }

  // MARK: toast + merge banner

  private renderToast(): void {
    const toast = this.state.toast;
    if (!toast || toast.at === this.lastToast) return;
    this.lastToast = toast.at;
    this.toast.textContent = toast.text;
    this.toast.style.display = "block";
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(
      () => (this.toast.style.display = "none"),
      TOAST_VISIBLE_MS
    );
  }

  private renderBanner(): void {
    const conflicts = this.state.conflicts;
    if (!this.changed("banner", conflicts)) return;
    if (conflicts.length === 0) {
      this.banner.style.display = "none";
      return;
    }
    clear(this.banner);
    this.banner.append(
      h("span", {
        text:
          conflicts.length === 1
            ? "Mokun changed 1 item you were editing — your version is kept."
            : `Mokun changed ${conflicts.length} items you were editing — your versions are kept.`
      }),
      h("button", {
        class: "wb-primary",
        attrs: { type: "button" },
        text: "OK",
        on: { click: () => this.context.store.set({ conflicts: [] }) }
      })
    );
    this.banner.style.display = "flex";
  }
}

function beep(): void {
  try {
    const legacyAudioContext = Reflect.get(window, "webkitAudioContext") as
      typeof AudioContext | undefined;
    const AudioContextClass = window.AudioContext ?? legacyAudioContext;
    if (!AudioContextClass) return;
    const audio = new AudioContextClass();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.8);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.8);
  } catch {
    // No audio device or autoplay blocked: the red timer is the signal.
    return;
  }
}
