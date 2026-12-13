/* Mokun prototype shell — forms: validation, touched/dirty, submit lifecycle, server errors. */
(function (global) {
  "use strict";
  var P = global.Proto;
  var U = P._;
  var forms = {};
  var rules = {};
  var handlers = {};
  var failures = {};
  var DEFAULTS = {
    required: "This field is required.",
    email: "Enter a valid email address.",
    minlength: "Too short.",
    maxlength: "Too long.",
    pattern: "This does not look right.",
    match: "The values do not match.",
    min: "Too small.",
    max: "Too large."
  };

  /** A custom rule: `P.rule("username", (value, values) => taken ? "Already taken" : "")`. */
  P.rule = function (name, fn) {
    rules[name] = fn;
    return P;
  };
  /** The async submit of a form; throw `Error(message)` (or `err.fields = { name: msg }`) to fail. */
  P.submit = function (name, fn) {
    handlers[name] = fn;
    return P;
  };
  /** Make the next submit of `name` fail — the error path, for verification. */
  P.failNext = function (name, message) {
    failures[name] = message || "Something went wrong. Try again.";
    return P;
  };

  function fieldsOf(form) {
    return U.qa("input[name],select[name],textarea[name]", form);
  }
  function valueOf(el) {
    if (el.type === "checkbox") return el.checked;
    return el.value;
  }
  function valuesOf(form) {
    var out = {};
    fieldsOf(form).forEach(function (el) {
      if (el.type === "radio") {
        if (el.checked) out[el.name] = el.value;
        else if (!(el.name in out)) out[el.name] = "";
      } else out[el.name] = valueOf(el);
    });
    return out;
  }
  function msg(el, kind) {
    return el.getAttribute("data-msg-" + kind) || DEFAULTS[kind];
  }

  function check(el, values) {
    var v = valueOf(el);
    var empty = el.type === "checkbox" ? !v : String(v).trim() === "";
    if (el.hasAttribute("required") && empty) return msg(el, "required");
    if (empty) return "";
    var s = String(v);
    if (el.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return msg(el, "email");
    if (el.minLength > 0 && s.length < el.minLength) return msg(el, "minlength");
    if (el.maxLength > 0 && s.length > el.maxLength) return msg(el, "maxlength");
    if (el.getAttribute("pattern") && !new RegExp("^(?:" + el.getAttribute("pattern") + ")$").test(s)) return msg(el, "pattern");
    if (el.type === "number" && el.min !== "" && Number(s) < Number(el.min)) return msg(el, "min");
    if (el.type === "number" && el.max !== "" && Number(s) > Number(el.max)) return msg(el, "max");
    if (el.dataset.match && values[el.dataset.match] !== v) return msg(el, "match");
    var custom = (el.dataset.rule || "").split(/\s+/).filter(Boolean);
    for (var i = 0; i < custom.length; i++) {
      var out = rules[custom[i]] ? rules[custom[i]](v, values, el) : "";
      if (out) return out;
    }
    return "";
  }

  function show(form, el, message) {
    var wrap = el.closest(".ps-field") || el.parentElement;
    var out = U.q('[data-error-for="' + el.name + '"]', form);
    if (out) {
      out.textContent = message;
      out.id = out.id || "err-" + form.dataset.form + "-" + el.name;
      if (message) el.setAttribute("aria-describedby", out.id);
      else el.removeAttribute("aria-describedby");
    }
    el.setAttribute("aria-invalid", message ? "true" : "false");
    if (wrap) wrap.setAttribute("data-state", message ? "invalid" : el.dataset.touched ? "valid" : "");
  }

  function validate(form, only) {
    var values = valuesOf(form);
    var firstBad = null;
    fieldsOf(form).forEach(function (el) {
      if (only && el !== only) return;
      if (el.type === "radio" && el !== form.querySelector('input[name="' + el.name + '"]')) return;
      var message = check(el, values);
      show(form, el, message);
      if (message && !firstBad) firstBad = el;
    });
    return firstBad;
  }

  function sync(form) {
    var now = JSON.stringify(valuesOf(form));
    var dirty = now !== form._initial;
    form.setAttribute("data-dirty", dirty ? "true" : "false");
    U.qa("[data-needs-dirty]", form).forEach(function (b) { b.disabled = !dirty || form.dataset.state === "submitting"; });
    P.set("forms." + form.dataset.form + ".dirty", dirty);
    P.set("forms." + form.dataset.form + ".state", form.dataset.state || "idle");
  }
  function setState(form, state) {
    form.dataset.state = state;
    var busy = state === "submitting";
    U.qa("[type=submit]", form).forEach(function (b) {
      b.setAttribute("aria-busy", busy ? "true" : "false");
      if (!b.hasAttribute("data-needs-dirty")) b.disabled = busy;
    });
    sync(form);
  }

  async function onSubmit(form, ev) {
    ev.preventDefault();
    var name = form.dataset.form;
    var banner = U.q("[data-form-error]", form);
    if (banner) banner.hidden = true;
    fieldsOf(form).forEach(function (el) { el.dataset.touched = "1"; });
    var bad = validate(form);
    if (bad) {
      setState(form, "invalid");
      bad.focus();
      return;
    }
    setState(form, "submitting");
    try {
      if (failures[name]) {
        var message = failures[name];
        delete failures[name];
        await P.wait(500);
        throw new Error(message);
      }
      var result = handlers[name] ? await handlers[name](valuesOf(form)) : await P.wait(700);
      form._initial = JSON.stringify(valuesOf(form));
      setState(form, "success");
      P.emit("submitted", name, valuesOf(form), result);
      P.emit("submitted:" + name, valuesOf(form), result);
    } catch (err) {
      setState(form, "error");
      var fields = err && err.fields;
      if (fields) {
        Object.keys(fields).forEach(function (k) {
          var el = form.querySelector('[name="' + k + '"]');
          if (el) show(form, el, fields[k]);
        });
      }
      if (banner) {
        banner.textContent = (err && err.message) || "Something went wrong.";
        banner.hidden = false;
      }
      P.emit("failed", name, err);
    }
  }

  P.form = function (name) {
    var form = forms[name];
    if (!form) return null;
    return {
      el: form,
      values: function () { return valuesOf(form); },
      validate: function () { return !validate(form); },
      set: function (obj) {
        fieldsOf(form).forEach(function (el) {
          if (!(el.name in obj)) return;
          if (el.type === "checkbox") el.checked = Boolean(obj[el.name]);
          else if (el.type === "radio") el.checked = el.value === String(obj[el.name]);
          else el.value = obj[el.name];
        });
        form._initial = JSON.stringify(valuesOf(form));
        sync(form);
        return this;
      },
      /** Back to the values of the last successful save (or `set`), errors cleared. */
      revert: function () {
        this.set(JSON.parse(form._initial));
        return this.reset(true);
      },
      reset: function (keepValues) {
        if (!keepValues) form.reset();
        fieldsOf(form).forEach(function (el) { delete el.dataset.touched; show(form, el, ""); });
        var banner = U.q("[data-form-error]", form);
        if (banner) banner.hidden = true;
        form._initial = JSON.stringify(valuesOf(form));
        setState(form, "idle");
        return this;
      }
    };
  };

  U.clickers.push(function (ev, target) {
    var el = target.closest("[data-reveal]");
    if (!el) return false;
    var input = U.q('[name="' + el.dataset.reveal + '"]', U.root);
    if (input) {
      var shown = input.type === "text";
      input.type = shown ? "password" : "text";
      el.setAttribute("aria-pressed", shown ? "false" : "true");
    }
    return true;
  });

  U.inits.push(function () {
    U.qa("form[data-form]", U.root).forEach(function (form) {
      forms[form.dataset.form] = form;
      form.noValidate = true;
      form._initial = JSON.stringify(valuesOf(form));
      form.addEventListener("submit", function (ev) { onSubmit(form, ev); });
      form.addEventListener("focusout", function (ev) {
        var el = ev.target;
        if (!el.name) return;
        el.dataset.touched = "1";
        validate(form, el);
      });
      form.addEventListener("input", function (ev) {
        var el = ev.target;
        if (!el.name) return;
        if (el.dataset.touched || el.getAttribute("aria-invalid") === "true") validate(form, el);
        if (form.dataset.state === "success" || form.dataset.state === "error") setState(form, "idle");
        sync(form);
        P.emit("input", form.dataset.form, el.name, valueOf(el), valuesOf(form));
      });
      form.addEventListener("change", function () { sync(form); });
      sync(form);
    });
  });
})(window);
