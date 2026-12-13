/* Mokun prototype shell — layers: bottom sheets, modals, toast, drag-to-dismiss, focus trap. */
(function (global) {
  "use strict";
  var P = global.Proto;
  var U = P._;
  var open = [];
  var toastTimer = 0;
  var FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

  U.layerOpen = function () {
    return open.length > 0;
  };
  /** The screen under the layers is inert while one is open. */
  U.syncLayers = function () {
    var locked = open.length > 0;
    U.qa(".ps-screen.ps-in, .ps-tabbar", U.root).forEach(function (el) {
      el.toggleAttribute("inert", locked);
    });
    U.qa(".ps-layer", U.root).forEach(function (el) {
      var isTop = open.length > 0 && open[open.length - 1].el === el;
      el.toggleAttribute("inert", !isTop);
    });
  };

  function layer(id) {
    return U.q('.ps-layer[data-layer="' + id + '"]', U.root);
  }
  function focusIn(el) {
    var target = U.q("[data-focus]", el) || U.qa(FOCUSABLE, el)[0] || U.q(".ps-sheet", el);
    if (target) {
      if (!target.hasAttribute("tabindex") && !/^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(target.tagName))
        target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }
  }

  P.open = function (id) {
    var el = layer(id);
    if (!el) return U.warn("open: no layer " + id);
    if (open.some(function (l) { return l.el === el; })) return P;
    open.push({ el: el, opener: document.activeElement });
    el.classList.add("ps-open");
    U.syncLayers();
    P.emit("open", id);
    P.emit("open:" + id);
    setTimeout(function () { focusIn(el); }, 0);
    return P;
  };
  P.close = function () {
    var l = open.pop();
    if (!l) return P;
    l.el.classList.remove("ps-open");
    l.el.querySelector(".ps-sheet").style.transform = "";
    U.syncLayers();
    P.emit("close", l.el.dataset.layer);
    if (l.opener && l.opener.focus && document.contains(l.opener)) l.opener.focus({ preventScroll: true });
    return P;
  };
  P.closeAll = function () {
    while (open.length) P.close();
    return P;
  };

  /** One toast at a time: `P.toast("Saved", { action: { label: "Undo", run: fn } })`. */
  P.toast = function (message, opts) {
    opts = opts || {};
    var el = U.q(".ps-toast", U.root);
    if (!el) return U.warn("toast: no .ps-toast");
    el.textContent = "";
    var text = document.createElement("span");
    text.textContent = message;
    el.appendChild(text);
    if (opts.action) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = opts.action.label;
      btn.addEventListener("click", function () {
        opts.action.run();
        el.classList.remove("ps-show");
      });
      el.appendChild(btn);
    }
    el.classList.add("ps-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("ps-show"); }, opts.ms || 3200);
    return P;
  };

  U.clickers.push(function (ev, target) {
    var el = target.closest("[data-open],[data-close]");
    if (!el) return false;
    if (el.dataset.open) P.open(el.dataset.open);
    else P.close();
    return true;
  });

  document.addEventListener("keydown", function (ev) {
    if (!open.length || ev.key !== "Tab") return;
    var items = U.qa(FOCUSABLE, open[open.length - 1].el).filter(function (n) { return n.offsetParent !== null || n === document.activeElement; });
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  /* Drag a sheet down by its grabber or header to dismiss it. */
  U.inits.push(function () {
    var drag = null;
    U.root.addEventListener("pointerdown", function (ev) {
      var handle = ev.target.closest(".ps-grab,[data-drag]");
      var sheet = handle && handle.closest(".ps-layer[data-kind='sheet'] .ps-sheet");
      if (!sheet || !open.length) return;
      drag = { sheet: sheet, y0: ev.clientY, t0: ev.timeStamp, dy: 0 };
      sheet.style.transition = "none";
      if (handle.setPointerCapture) handle.setPointerCapture(ev.pointerId);
    });
    U.root.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      drag.dy = Math.max(0, (ev.clientY - drag.y0) / U.scale());
      drag.sheet.style.transform = "translateY(" + drag.dy + "px)";
    });
    function release(ev) {
      if (!drag) return;
      var d = drag;
      drag = null;
      d.sheet.style.transition = "";
      var fast = d.dy / Math.max(1, ev.timeStamp - d.t0) > 0.5;
      if (d.dy > 90 || (fast && d.dy > 20)) P.close();
      else d.sheet.style.transform = "";
    }
    U.root.addEventListener("pointerup", release);
    U.root.addEventListener("pointercancel", release);
  });
})(window);
