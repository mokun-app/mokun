/* Mokun prototype shell — pagers: swipe carousels, dots, segmented story progress, autoplay. */
(function (global) {
  "use strict";
  var P = global.Proto;
  var U = P._;
  var pagers = {};

  /**
   * `<div class="ps-pager" data-pager="intro" [data-mode="swipe|fade"]>` holding a `.ps-track`
   * of slides. `[data-dots-for="intro"]` and `[data-segments-for="intro"]` are filled in; the
   * store gets `pager.intro.{index,n,count,first,last}`. `data-autoplay` (ms) on a segmented
   * pager advances when the active segment's fill animation ends.
   */
  function build(el) {
    var id = el.dataset.pager;
    var track = U.q(".ps-track", el);
    var slides = [];
    var fade = el.dataset.mode === "fade";
    var api = { id: id, el: el, index: 0, count: 0 };
    var dots = U.q('[data-dots-for="' + id + '"]', U.root);
    var segs = U.q('[data-segments-for="' + id + '"]', U.root);

    function marks() {
      slides = Array.prototype.slice.call(track.children);
      api.count = slides.length;
      if (dots) {
        dots.setAttribute("role", "group");
        dots.setAttribute("aria-label", dots.getAttribute("aria-label") || "Pages");
        dots.innerHTML = slides.map(function (_, i) {
          return '<button type="button" class="ps-dot" data-page="' + i + '" aria-label="' + (i + 1) + ' / ' + slides.length + '"></button>';
        }).join("");
      }
      if (segs) {
        segs.innerHTML = slides.map(function () { return "<i><b></b></i>"; }).join("");
        segs.setAttribute("aria-hidden", "true");
        if (el.dataset.autoplay) segs.style.setProperty("--ps-seg-dur", el.dataset.autoplay + "ms");
        else segs.setAttribute("data-static", "");
      }
    }
    if (dots) {
      dots.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-page]");
        if (b) api.go(Number(b.dataset.page));
      });
    }
    marks();

    function paint() {
      var i = api.index;
      if (!fade) track.style.transform = "translateX(" + -i * 100 + "%)";
      slides.forEach(function (s, k) {
        s.classList.toggle("ps-slide-on", k === i);
        s.toggleAttribute("inert", k !== i);
        s.setAttribute("aria-hidden", k === i ? "false" : "true");
      });
      if (dots) U.qa(".ps-dot", dots).forEach(function (d, k) {
        if (k === i) d.setAttribute("aria-current", "true");
        else d.removeAttribute("aria-current");
      });
      if (segs) U.qa("i", segs).forEach(function (s, k) {
        s.classList.toggle("ps-seg-done", k < i);
        s.classList.toggle("ps-seg-on", k === i);
      });
      var base = "pager." + id + ".";
      P.set(base + "index", i).set(base + "n", i + 1).set(base + "count", slides.length);
      P.set(base + "first", i === 0).set(base + "last", i === slides.length - 1);
    }
    api.go = function (to, quiet) {
      var next = Math.max(0, Math.min(slides.length - 1, to));
      if (to > slides.length - 1 && !quiet) P.emit("pager-end", id);
      if (next === api.index && !quiet) return api;
      api.index = next;
      paint();
      P.emit("pager", { id: id, index: next, count: slides.length });
      return api;
    };
    api.next = function () { return api.go(api.index + 1); };
    api.prev = function () { return api.go(api.index - 1); };
    api.paint = paint;
    /** Slides were added or removed from script: rebuild the marks and start again at the first. */
    api.refresh = function () {
      marks();
      api.index = 0;
      paint();
      return api;
    };

    if (!fade) swipe(el, track, api);
    if (segs && el.dataset.autoplay) {
      segs.addEventListener("animationend", function (ev) {
        if (ev.target.tagName === "B") api.next();
      });
      var hold = function (on) {
        el.classList.toggle("ps-hold", on);
        segs.classList.toggle("ps-hold", on);
      };
      el.addEventListener("pointerdown", function () { hold(true); });
      ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) {
        el.addEventListener(t, function () { hold(false); });
      });
    }
    el.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowRight") api.next();
      else if (ev.key === "ArrowLeft") api.prev();
    });
    el.setAttribute("aria-roledescription", "carousel");
    paint();
    return api;
  }

  function swallow(e) {
    e.stopPropagation();
    e.preventDefault();
  }

  /** Horizontal drag with rubber band, velocity snap and a swallowed click after a drag. */
  function swipe(el, track, api) {
    var drag = null;
    el.addEventListener("pointerdown", function (ev) {
      if (ev.target.closest("input,select,textarea,[data-no-swipe]")) return;
      drag = { x0: ev.clientX, y0: ev.clientY, t0: ev.timeStamp, dx: 0, w: el.getBoundingClientRect().width / U.scale(), on: false };
    });
    el.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      var dx = (ev.clientX - drag.x0) / U.scale();
      if (!drag.on) {
        if (Math.abs(dx) < 8 || Math.abs(ev.clientY - drag.y0) > Math.abs(ev.clientX - drag.x0)) return;
        drag.on = true;
        track.classList.add("ps-dragging");
        if (el.setPointerCapture) el.setPointerCapture(ev.pointerId);
      }
      var edge = (api.index === 0 && dx > 0) || (api.index === api.count - 1 && dx < 0);
      drag.dx = edge ? dx * 0.3 : dx;
      track.style.transform = "translateX(calc(" + -api.index * 100 + "% + " + drag.dx + "px))";
    });
    function release(ev) {
      if (!drag) return;
      var d = drag;
      drag = null;
      if (!d.on) return;
      track.classList.remove("ps-dragging");
      var fast = Math.abs(d.dx) / Math.max(1, ev.timeStamp - d.t0) > 0.35;
      var step = Math.abs(d.dx) > d.w * 0.2 || (fast && Math.abs(d.dx) > 24) ? (d.dx < 0 ? 1 : -1) : 0;
      el.addEventListener("click", swallow, true);
      setTimeout(function () { el.removeEventListener("click", swallow, true); }, 60);
      if (step) api.go(api.index + step);
      api.paint();
    }
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
  }

  P.pager = function (id) {
    return pagers[id];
  };

  U.clickers.push(function (ev, target) {
    var el = target.closest("[data-pager-next],[data-pager-prev],[data-pager-goto]");
    if (!el) return false;
    var kind = el.hasAttribute("data-pager-next") ? "next" : el.hasAttribute("data-pager-prev") ? "prev" : "goto";
    var parts = (el.getAttribute("data-pager-" + kind) || "").split(":");
    var host = el.closest("[data-pager]");
    var pager = pagers[parts[0] || (host && host.dataset.pager)];
    if (!pager) {
      U.warn("no pager for " + parts[0]);
      return true;
    }
    if (kind === "goto") pager.go(Number(parts[1]));
    else pager[kind]();
    return true;
  });

  U.inits.push(function () {
    U.qa("[data-pager]", U.root).forEach(function (el) {
      pagers[el.dataset.pager] = build(el);
    });
  });
})(window);
