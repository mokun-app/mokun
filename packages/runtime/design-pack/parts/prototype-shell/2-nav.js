/* Mokun prototype shell — navigation: screen registry, tab stacks, push/pop/reset, back gesture. */
(function (global) {
  "use strict";
  var P = global.Proto;
  var U = P._;
  var screens = {};
  var stacks = {};
  var tabs = [];
  var active = null;
  var tabless = false;
  var guards = {};
  /** `data-*` attributes the shell reads itself; every other one on a `data-go` is a screen param. */
  var SHELL_ATTRS = /^(go|params|leadsTo|show|bind|fmt|class|attr|style|model|set|toggle|do|arg|open|close|reset|tabBtn|focus|drag|reveal|page|status|tabbar)$/;

  function stack() {
    return stacks[active];
  }
  function top() {
    var st = stack();
    return st[st.length - 1];
  }
  function indexIn(st, id) {
    for (var i = 0; i < st.length; i++) if (st[i].id === id) return i;
    return -1;
  }
  function setClass(el, cls) {
    el.classList.remove("ps-in", "ps-behind", "ps-away", "ps-off");
    el.classList.add(cls);
    if (cls === "ps-in") {
      el.removeAttribute("inert");
      el.removeAttribute("aria-hidden");
    } else {
      el.setAttribute("inert", "");
      el.setAttribute("aria-hidden", "true");
    }
  }
  function paramsOf(el, extra) {
    var params = {};
    if (el.dataset.params) {
      try {
        params = JSON.parse(el.dataset.params);
      } catch (e) {
        U.warn("data-params is not JSON on " + el.dataset.screen);
      }
    }
    return Object.assign(params, extra || {});
  }

  /** Derive every screen's class (and the tab bar) from the stacks. */
  function apply() {
    var st = stack();
    var cls = {};
    tabs.forEach(function (t) {
      if (t !== active) stacks[t].forEach(function (e) { cls[e.id] = "ps-away"; });
    });
    st.forEach(function (e, i) {
      cls[e.id] = i === st.length - 1 ? "ps-in" : i === st.length - 2 ? "ps-behind" : "ps-away";
    });
    Object.keys(screens).forEach(function (id) {
      if (screens[id].el) setClass(screens[id].el, cls[id] || "ps-off");
    });
    var cur = top();
    var el = screens[cur.id].el;
    U.root.setAttribute("data-tabbar", tabs.length && el.dataset.tabbar !== "off" ? "on" : "off");
    U.qa(".ps-tab[data-tab-btn]", U.root).forEach(function (b) {
      if (b.dataset.tabBtn === active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    P.set("route.id", cur.id).set("route.tab", active).set("route.depth", st.length);
    P.set("route.params", cur.params);
    U.syncLayers();
    statusStyle(el);
  }

  function enter(entry, quiet) {
    var s = screens[entry.id];
    if (s.enter) s.enter(entry.params, s.el);
    P.emit("enter", entry.id, entry.params);
    P.emit("enter:" + entry.id, entry.params);
    if (!quiet) focusScreen(s.el);
  }
  function focusScreen(el) {
    var target = U.q("[data-focus]", el) || el;
    try {
      target.focus({ preventScroll: true });
    } catch (e) {
      /* a detached element cannot take focus */
    }
  }

  /** Light or dark status bar from the current screen's background (or `data-status`). */
  function statusStyle(el) {
    var phone = U.q(".df-iphone");
    if (!phone || !global.getComputedStyle) return;
    var dark = el.dataset.status === "dark";
    if (!el.dataset.status) {
      var m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(el).backgroundColor);
      if (m) dark = 0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3] < 128;
    }
    phone.classList.toggle("df-dark", dark);
  }
  var recheck = 0;
  P.on("render", function () {
    if (!active || !stacks[active]) return;
    statusStyle(screens[top().id].el);
    // a background that transitions is only read right once it has settled
    clearTimeout(recheck);
    recheck = setTimeout(function () { statusStyle(screens[top().id].el); }, 520);
  });

  /** `fn()` runs before a back from `id`; returning false keeps the screen (unsaved changes). */
  P.guard = function (id, fn) {
    guards[id] = fn;
    return P;
  };
  P.screen = function (id, hooks) {
    screens[id] = Object.assign(screens[id] || { id: id }, hooks);
    return P;
  };

  /** Push `id`; going to a screen already on the stack pops back to it. */
  P.go = function (id, params) {
    var s = screens[id];
    if (!s || !s.el) return U.warn("go: no screen " + id);
    var st = stack();
    var i = indexIn(st, id);
    var entry = { id: id, params: paramsOf(s.el, params) };
    if (i === st.length - 1) {
      st[i] = entry;
      enter(entry, true);
      P.set("route.params", entry.params);
      return P;
    }
    if (i >= 0) {
      st.length = i + 1;
      st[i] = entry;
    } else {
      setClass(s.el, "ps-off");
      void s.el.offsetWidth;
      st.push(entry);
    }
    apply();
    enter(entry);
    return P;
  };
  P.back = function () {
    var st = stack();
    if (U.layerOpen()) return P.close();
    if (st.length < 2) return P;
    var guard = guards[top().id];
    if (guard && guard() === false) return P;
    var left = st.pop();
    apply();
    var s = screens[left.id];
    if (s.leave) s.leave(s.el);
    P.emit("leave", left.id);
    focusScreen(screens[top().id].el);
    return P;
  };
  P.tab = function (id) {
    if (tabs.indexOf(id) < 0) return U.warn("tab: no tab " + id);
    if (id === active) {
      if (stack().length > 1) {
        stack().length = 1;
        apply();
      } else {
        var body = U.q(".ps-body", screens[top().id].el);
        if (body) body.scrollTo ? body.scrollTo({ top: 0 }) : (body.scrollTop = 0);
      }
      return P;
    }
    active = id;
    apply();
    P.emit("tab", id);
    enter(top());
    return P;
  };
  /** Replace the whole stack by `id` (a tab root or the single-flow root), cross-fading. */
  P.reset = function (id) {
    var s = screens[id];
    if (!s || !s.el) return U.warn("reset: no screen " + id);
    var tab = s.el.dataset.tab;
    if (tab && tabs.indexOf(tab) >= 0) {
      active = tab;
      stacks[tab] = [{ id: id, params: paramsOf(s.el) }];
    } else {
      if (tabless) active = "main";
      stacks[active] = [{ id: id, params: paramsOf(s.el) }];
    }
    if (!s.el.classList.contains("ps-in")) {
      setClass(s.el, "ps-away");
      void s.el.offsetWidth;
    }
    apply();
    enter(top());
    return P;
  };
  /** Jump to any screen (screen list, verification): a tab root switches, others push or reset. */
  P.visit = function (id) {
    var s = screens[id];
    if (!s || !s.el) return U.warn("visit: no screen " + id);
    if (tabless || (s.el.dataset.tab && s.el.dataset.tab !== active)) return P.reset(id);
    if (s.el.dataset.tab) return stack().length > 1 ? P.tab(active) : P;
    return P.go(id);
  };
  P.current = function () {
    var cur = top();
    return { id: cur.id, tab: active, params: cur.params, stack: stack().map(function (e) { return e.id; }) };
  };
  P.screens = function () {
    return Object.keys(screens);
  };
  U.screenEls = function () {
    return Object.keys(screens).map(function (id) { return screens[id]; });
  };
  U.tabs = function () {
    return tabs.slice();
  };
  U.screenIds = P.screens;

  U.clickers.push(function (ev, target) {
    var el = target.closest("[data-go],[data-back],[data-tab-btn],[data-reset]");
    if (!el) return false;
    if (el.hasAttribute("data-back")) P.back();
    else if (el.dataset.tabBtn) P.tab(el.dataset.tabBtn);
    else if (el.dataset.reset) P.reset(el.dataset.reset);
    else {
      var extra = {};
      Object.keys(el.dataset).forEach(function (k) {
        if (!SHELL_ATTRS.test(k)) extra[k] = el.dataset[k];
      });
      if (el.dataset.params) Object.assign(extra, paramsOf(el));
      P.go(el.dataset.go, extra);
    }
    return true;
  });

  /* Edge swipe back: the screen follows the pointer, the one below slides in. */
  function edgeSwipe() {
    var drag = null;
    U.root.addEventListener("pointerdown", function (ev) {
      var r = U.root.getBoundingClientRect();
      var x = (ev.clientX - r.left) / U.scale();
      if (x > 22 || stack().length < 2 || U.layerOpen()) return;
      var st = stack();
      drag = {
        x0: ev.clientX,
        t0: ev.timeStamp,
        w: r.width / U.scale(),
        cur: screens[st[st.length - 1].id].el,
        under: screens[st[st.length - 2].id].el,
        dx: 0
      };
      U.root.classList.add("ps-dragging");
      if (U.root.setPointerCapture) U.root.setPointerCapture(ev.pointerId);
    });
    U.root.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      drag.dx = Math.max(0, (ev.clientX - drag.x0) / U.scale());
      drag.cur.style.transform = "translateX(" + drag.dx + "px)";
      drag.under.style.transform = "translateX(" + (-0.28 * (1 - drag.dx / drag.w) * 100) + "%)";
    });
    function release(ev) {
      if (!drag) return;
      var d = drag;
      drag = null;
      var fast = d.dx / Math.max(1, ev.timeStamp - d.t0) > 0.45;
      var commit = d.dx > d.w * 0.35 || (fast && d.dx > 24);
      U.root.classList.remove("ps-dragging");
      d.cur.style.transform = "";
      d.under.style.transform = "";
      if (commit) P.back();
    }
    U.root.addEventListener("pointerup", release);
    U.root.addEventListener("pointercancel", release);
  }

  document.addEventListener("keydown", function (ev) {
    if (!U.root) return;
    if (ev.key === "Escape" || (ev.altKey && ev.key === "ArrowLeft")) P.back();
  });

  U.inits.push(function (opts) {
    U.qa(".ps-screen[data-screen]", U.root).forEach(function (el) {
      var id = el.dataset.screen;
      screens[id] = Object.assign(screens[id] || { id: id }, { el: el });
      el.setAttribute("tabindex", "-1");
    });
    tabs = U.qa(".ps-tab[data-tab-btn]", U.root).map(function (b) { return b.dataset.tabBtn; });
    tabless = tabs.length === 0;
    var first = opts.initial || Object.keys(screens)[0];
    if (!screens[first]) return U.warn("start: no initial screen " + first);
    if (tabless) {
      tabs = [];
      stacks.main = [{ id: first, params: paramsOf(screens[first].el) }];
      active = "main";
    } else {
      tabs.forEach(function (t) {
        var rootEl = U.qa(".ps-screen[data-tab]", U.root).filter(function (e) { return e.dataset.tab === t; })[0];
        if (!rootEl) return U.warn("tab " + t + " has no screen with data-tab=" + t);
        stacks[t] = [{ id: rootEl.dataset.screen, params: paramsOf(rootEl) }];
      });
      active = screens[first].el.dataset.tab || tabs[0];
      stacks[active] = [{ id: first, params: paramsOf(screens[first].el) }];
    }
    U.root.classList.add("ps-boot");
    apply();
    U.ready.push(function () {
      enter(top(), true);
    });
    requestAnimationFrame(function () {
      U.root.classList.remove("ps-boot");
    });
    edgeSwipe();
  });
})(window);
