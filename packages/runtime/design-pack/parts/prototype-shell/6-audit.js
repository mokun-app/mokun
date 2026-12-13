/* Mokun prototype shell — audit: every screen reachable, every control wired, no dangling target. */
(function (global) {
  "use strict";
  var P = global.Proto;
  var U = P._;
  var WIRED = "[data-go],[data-back],[data-tab-btn],[data-reset],[data-open],[data-close],[data-set],[data-toggle],[data-do],[data-pager-next],[data-pager-prev],[data-pager-goto],[data-page],[data-reveal],[data-leads-to],[data-model]";

  function words(s) {
    return String(s || "").split(/\s+/).filter(Boolean);
  }
  function label(el) {
    return el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : "") + ' "' + (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30) + '"';
  }

  /**
   * Static check of the click-through: `unreachable` screens no control leads to, `dead`
   * controls that do nothing, `missing` targets that name no screen, layer or action.
   * `data-leads-to="a b"` declares where a `data-do` control navigates from script.
   */
  P.audit = function () {
    var ids = P.screens();
    var layers = U.qa(".ps-layer[data-layer]", U.root).map(function (l) { return l.dataset.layer; });
    var reached = {};
    var missing = [];
    var dead = [];
    var cur = P.current();
    reached[cur.id] = true;
    U.tabs().forEach(function (t) {
      var root = U.qa(".ps-screen[data-tab]", U.root).filter(function (e) { return e.dataset.tab === t; })[0];
      if (root) reached[root.dataset.screen] = true;
    });
    function target(id, el, kind) {
      if (ids.indexOf(id) < 0) missing.push(kind + " " + id + " (" + label(el) + ")");
      else reached[id] = true;
    }
    U.qa("[data-go],[data-reset],[data-leads-to]", U.root).forEach(function (el) {
      if (el.dataset.go) target(el.dataset.go, el, "screen");
      if (el.dataset.reset) target(el.dataset.reset, el, "screen");
      words(el.dataset.leadsTo).forEach(function (id) { target(id, el, "screen"); });
    });
    U.qa("[data-open]", U.root).forEach(function (el) {
      if (layers.indexOf(el.dataset.open) < 0) missing.push("layer " + el.dataset.open + " (" + label(el) + ")");
    });
    U.qa("[data-do]", U.root).forEach(function (el) {
      if (!P.hasAction(el.dataset.do)) missing.push("action " + el.dataset.do + " (" + label(el) + ")");
    });
    U.qa("button, a[href], [role=button], [role=tab], [role=switch], input[type=submit]", U.root).forEach(function (el) {
      if (el.matches(WIRED) || el.closest("[data-dots-for],[data-segments-for]")) return;
      var form = el.closest("form[data-form]");
      if (form && (el.type === "submit" || !el.hasAttribute("type"))) return;
      if (el.matches("[data-inert-ok]")) return;
      dead.push(label(el));
    });
    var unreachable = ids.filter(function (id) { return !reached[id]; });
    return { screens: ids, layers: layers, unreachable: unreachable, dead: dead, missing: missing, ok: !unreachable.length && !dead.length && !missing.length };
  };
})(window);
