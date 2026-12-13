/* Mokun prototype shell — core: state store, bindings, actions, fit. No library. */
(function (global) {
  "use strict";
  var P = (global.Proto = global.Proto || {});
  var U = (P._ = { clickers: [], inits: [], ready: [] });
  var data = {};
  var derived = {};
  var views = [];
  var listeners = {};
  var actions = {};
  var formats = {};
  var queued = false;
  var scale = 1;

  U.q = function (sel, ctx) {
    return (ctx || document).querySelector(sel);
  };
  U.qa = function (sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  };
  U.warn = function (msg) {
    if (global.console) console.warn("[Proto] " + msg);
  };
  U.reduced = function () {
    return (
      document.documentElement.getAttribute("data-motion") === "off" ||
      Boolean(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches)
    );
  };

  function getPath(path) {
    return String(path)
      .split(".")
      .reduce(function (o, k) {
        return o == null ? undefined : o[k];
      }, data);
  }
  function setPath(path, value) {
    var keys = String(path).split(".");
    var o = data;
    for (var i = 0; i < keys.length - 1; i++) {
      if (typeof o[keys[i]] !== "object" || o[keys[i]] === null) o[keys[i]] = {};
      o = o[keys[i]];
    }
    var last = keys[keys.length - 1];
    if (o[last] === value) return;
    o[last] = value;
    schedule();
  }

  P.get = getPath;
  P.set = function (path, value) {
    setPath(path, value);
    return P;
  };
  P.update = function (path, fn) {
    setPath(path, fn(getPath(path)));
    return P;
  };
  P.state = function () {
    return JSON.parse(JSON.stringify(data));
  };
  /** A value computed from the state, written back to `path` before every render. */
  P.derive = function (path, fn) {
    derived[path] = fn;
    schedule();
    return P;
  };
  /** Re-render `el` with `fn(state)` (an HTML string) whenever the result changes. */
  P.view = function (el, fn) {
    var node = typeof el === "string" ? U.q(el) : el;
    if (!node) return U.warn("view: no element " + el);
    views.push({ el: node, fn: fn, html: null });
    schedule();
    return P;
  };
  P.action = function (name, fn) {
    actions[name] = fn;
    return P;
  };
  P.hasAction = function (name) {
    return Boolean(actions[name]);
  };
  P.format = function (name, fn) {
    formats[name] = fn;
    return P;
  };
  P.on = function (name, fn) {
    (listeners[name] = listeners[name] || []).push(fn);
    return P;
  };
  P.emit = function (name) {
    var args = Array.prototype.slice.call(arguments, 1);
    (listeners[name] || []).forEach(function (fn) {
      fn.apply(null, args);
    });
  };
  P.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  P.wait = function (ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  };

  function schedule() {
    if (queued) return;
    queued = true;
    Promise.resolve().then(P.render);
  }

  /** `path`, `!path`, `path=value`, `path!=value` against the state. */
  function test(expr) {
    expr = String(expr).trim();
    var m = /^(!?)([\w.-]+?)\s*(!?=)\s*(.+)$/.exec(expr);
    if (m) {
      var eq = String(getPath(m[2])) === m[4];
      return (m[3] === "=") === eq !== (m[1] === "!");
    }
    var neg = expr.charAt(0) === "!";
    var v = getPath(neg ? expr.slice(1) : expr);
    var truthy = Array.isArray(v) ? v.length > 0 : Boolean(v);
    return neg ? !truthy : truthy;
  }
  U.test = test;

  function show(v, fmt) {
    if (fmt && formats[fmt]) return formats[fmt](v);
    return v == null ? "" : String(v);
  }

  function renderBindings() {
    U.qa("[data-bind]").forEach(function (el) {
      var text = show(getPath(el.dataset.bind), el.dataset.fmt);
      if (el.textContent !== text) el.textContent = text;
    });
    U.qa("[data-show]").forEach(function (el) {
      el.hidden = !test(el.dataset.show);
    });
    U.qa("[data-class]").forEach(function (el) {
      el.dataset.class.split(";").forEach(function (pair) {
        var i = pair.indexOf(":");
        if (i > 0) el.classList.toggle(pair.slice(0, i).trim(), test(pair.slice(i + 1)));
      });
    });
    U.qa("[data-style]").forEach(function (el) {
      el.dataset.style.split(";").forEach(function (pair) {
        var i = pair.indexOf(":");
        if (i < 1) return;
        var name = pair.slice(0, i).trim();
        var v = getPath(pair.slice(i + 1).trim());
        if (name.indexOf("--") === 0) el.style.setProperty(name, v == null ? "" : String(v));
        else el.style[name] = v == null ? "" : String(v);
      });
    });
    U.qa("[data-attr]").forEach(function (el) {
      el.dataset.attr.split(";").forEach(function (pair) {
        var i = pair.indexOf(":");
        if (i < 1) return;
        var name = pair.slice(0, i).trim();
        var on = test(pair.slice(i + 1));
        if (/^aria-/.test(name)) el.setAttribute(name, on ? "true" : "false");
        else if (on) el.setAttribute(name, "");
        else el.removeAttribute(name);
      });
    });
    U.qa("[data-model]").forEach(function (el) {
      var v = getPath(el.dataset.model);
      if (el.type === "checkbox") el.checked = Boolean(v);
      else if (el.type === "radio") el.checked = String(v) === el.value;
      else if (document.activeElement !== el && String(v == null ? "" : v) !== el.value)
        el.value = v == null ? "" : v;
    });
  }

  P.render = function () {
    queued = false;
    Object.keys(derived).forEach(function (path) {
      var keys = path.split(".");
      var o = data;
      for (var i = 0; i < keys.length - 1; i++) {
        if (typeof o[keys[i]] !== "object" || o[keys[i]] === null) o[keys[i]] = {};
        o = o[keys[i]];
      }
      o[keys[keys.length - 1]] = derived[path](data);
    });
    renderBindings();
    views.forEach(function (view) {
      var html = view.fn(data);
      if (html !== view.html) {
        view.html = html;
        view.el.innerHTML = html;
        renderBindings();
      }
    });
    P.emit("render");
  };

  function onModel(ev) {
    var el = ev.target;
    var path = el && el.dataset && el.dataset.model;
    if (!path) return;
    if (el.type === "checkbox") setPath(path, el.checked);
    else if (el.type === "radio") {
      if (el.checked) setPath(path, el.value);
    } else if (el.type === "range" || el.type === "number") setPath(path, Number(el.value));
    else setPath(path, el.value);
  }

  U.clickers.push(function (ev, target) {
    var el = target.closest("[data-set],[data-toggle],[data-do]");
    if (!el) return false;
    if (el.dataset.set) {
      var i = el.dataset.set.indexOf("=");
      var raw = el.dataset.set.slice(i + 1);
      var val = raw === "true" ? true : raw === "false" ? false : raw;
      setPath(el.dataset.set.slice(0, i), val);
    }
    if (el.dataset.toggle) setPath(el.dataset.toggle, !getPath(el.dataset.toggle));
    if (el.dataset.do) {
      var fn = actions[el.dataset.do];
      if (fn) fn({ el: el, arg: el.dataset.arg, event: ev, state: data });
      else U.warn("no action " + el.dataset.do);
    }
    return true;
  });

  U.fit = function () {
    var phone = U.q(".df-iphone");
    var wrap = U.q(".ps-fit");
    if (!phone || !wrap) return;
    var pad = global.innerWidth < 600 ? 8 : 40;
    scale = Math.min(1, (global.innerWidth - pad) / 417, (global.innerHeight - pad) / 876);
    phone.style.transform = scale < 1 ? "scale(" + scale + ")" : "";
    wrap.style.width = Math.round(417 * scale) + "px";
    wrap.style.height = Math.round(876 * scale) + "px";
  };
  /** CSS px per client px inside the frame: pointer deltas divide by it. */
  U.scale = function () {
    return scale || 1;
  };

  /**
   * Start the app: `initial` is the first screen, `state` the starting store.
   * Modules (navigation, layers, pagers, forms) initialise in file order.
   */
  P.start = function (opts) {
    opts = opts || {};
    U.root = U.q(opts.root || ".ps-app");
    if (!U.root) return U.warn("start: no .ps-app root");
    Object.keys(opts.state || {}).forEach(function (k) {
      data[k] = opts.state[k];
    });
    U.root.addEventListener("click", function (ev) {
      var target = ev.target.closest ? ev.target : ev.target.parentElement;
      for (var i = 0; i < U.clickers.length; i++) {
        if (U.clickers[i](ev, target)) return;
      }
    });
    U.root.addEventListener("input", onModel);
    U.root.addEventListener("change", onModel);
    U.inits.forEach(function (init) {
      init(opts);
    });
    U.ready.forEach(function (fn) {
      fn();
    });
    U.fit();
    global.addEventListener("resize", U.fit);
    P.render();
    document.documentElement.setAttribute("data-proto", "ready");
    return P;
  };
})(window);
