import { HARNESS_HOST_LINE } from "./run-analysis-host-channel.js";
import { PYTHON_FIGURE_READER } from "./run-analysis-python-numeric.js";
import { PYTHON_REQUEST_RUNNER } from "./run-analysis-python-request.js";
import { PYTHON_SANDBOX_GUARD } from "./run-analysis-python-guard.js";

/**
 * Names the harness defines before the program runs (non-module ones; `pd`,
 * `np` and `json` are also importable). An `import` of one of them fails, so
 * the lint names the global instead of a missing module.
 */
export const ANALYSIS_PRELOADED_NAMES: ReadonlySet<string> = new Set([
  "df",
  "dfs",
  "texts",
  "row_refs",
  "data",
  "rows",
  "columns",
  "file_text",
  "read_document",
  "OUT_DIR"
]);

/**
 * Isolated Python harness injected into the bundled interpreter.
 * Keeping the transport payload separate from the host runner prevents the
 * runner from becoming a mixed concern and keeps the executable TypeScript
 * module small enough to audit.
 */
export const SANDBOX_HARNESS = String.raw`
import ast, builtins, contextlib, io, json, os, re, sys, time, unicodedata

${HARNESS_HOST_LINE}
${PYTHON_SANDBOX_GUARD}

def _clean(obj, depth=0):
    if depth > 12:
        return str(obj)
    if obj is None or isinstance(obj, (bool, int, float, str)):
        if isinstance(obj, float) and obj != obj:
            return None
        return obj
    if isinstance(obj, dict):
        return {str(k): _clean(v, depth + 1) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [_clean(v, depth + 1) for v in obj]
    for conv in ("item", "isoformat"):
        fn = getattr(obj, conv, None)
        if callable(fn):
            try:
                return _clean(fn(), depth + 1)
            except Exception:
                pass
    td = getattr(obj, "to_dict", None)
    if callable(td):
        try:
            return _clean(td(), depth + 1)
        except Exception:
            pass
    return str(obj)

${PYTHON_FIGURE_READER}
def _coerce(df, pd, ambiguous=None):
    # Numeric-looking text columns become numbers (decimal comma only on
    # unambiguous evidence); identifiers with leading zeros stay text.
    # A column of only dotted groups ("13.800", "4.350") is 13800 in German
    # and 13.8 in English: it stays text and is reported in "ambiguous",
    # unless a value has several groups ("1.234.567" can only be thousands).
    # Currency, space / apostrophe / lakh grouping and non-Latin digits are
    # stripped first (_figure); the separator rules below see only the figure.
    for col in df.columns:
        series = df[col]
        if not (pd.api.types.is_object_dtype(series.dtype) or pd.api.types.is_string_dtype(series.dtype)):
            continue
        normalized = series.replace(r"^\s*$", None, regex=True)
        normalized = normalized.map(lambda v: v if pd.isna(v) else _cell_figure(v))
        values = normalized.dropna().astype(str).str.strip()
        values = values[values != ""]
        if values.empty or values.str.match(r"^[+-]?0\d").any():
            continue  # Preserve identifiers with significant leading zeros.
        dotted = values.str.fullmatch(r"[+-]?[1-9]\d{0,2}(?:\.\d{3})+")
        if dotted.all():
            if values.str.contains(r"\.\d{3}\.", regex=True).any():
                df[col] = pd.to_numeric(normalized.str.replace(".", "", regex=False), errors="coerce")
            elif ambiguous is not None:
                ambiguous.append(str(col))
            continue
        # Infer decimal comma only from unambiguous fractional evidence;
        # '1,234' alone can mean either 1234 or 1.234, so leave it textual.
        comma = values.str.fullmatch(r"[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?")
        if comma.all() and values.str.contains(r",(?:\d{1,2}|\d{4,})$").any():
            normalized = normalized.str.replace(".", "", regex=False).str.replace(",", ".", regex=False)
        elif values.str.contains(",", regex=False).any():
            continue
        coerced = pd.to_numeric(normalized, errors="coerce")
        if coerced.notna().any() and (coerced.notna() | normalized.isna()).all():
            df[col] = coerced
    return df

# An overview without code shows full cards for this many frames.
_OVERVIEW_FRAME_CARDS = 12

# Every preloaded name, for the error copy that must make the next call
# self-correcting (texts is the shape of text-only inputs such as invoices).
_AVAILABLE = ("Available: df, dfs, texts (input name -> extracted text of each input), "
              "row_refs, pd, np, json, data, rows, columns, file_text, read_document(ref), OUT_DIR.")

# Host bridge: the host line after the payload answers each request this
# program writes to the real stdout (prints go to the logs buffer). The host
# resolves refs through the chat's read grants and the one document plane —
# the same extraction, OCR and refs that citations and the row check use.
_RPC_PREFIX = "\x1eMOKUN-RPC "

def _rpc(method, **params):
    sys.__stdout__.write(_RPC_PREFIX + json.dumps({"method": method, "params": params}) + "\n")
    sys.__stdout__.flush()
    line = _host_line()
    if not line:
        raise RuntimeError("the host closed the %s bridge" % method)
    reply = json.loads(line)
    if not reply.get("ok"):
        raise OSError(reply.get("error") or "%s failed" % method)
    return reply.get("value")

def read_document(ref):
    """Text, units and tables of any file the chat can read (PDF, Office, scans,
    mails, images, audio): read_document("invoice.pdf"), read_document("x.xlsx#Costs!A1:F40").
    Returns {"file", "kind", "text", "units": [{"ref", "kind", "index", "title", "text"}],
    "tables": [{"name", "ref", "columns", "rows"}]}."""
    return _rpc("read_document", ref=str(ref))

def _apply_limits(limits):
    # CPU seconds, written-file size and open files per process. Memory is
    # watched by the host (RSS of the whole tree): RLIMIT_AS is not enforced
    # on macOS. Best effort where a platform lacks a limit.
    try:
        import resource
    except ImportError:
        return
    # RLIMIT_CPU counts the whole process: each request gets its budget on top
    # of what the kernel has used so far.
    usage = resource.getrusage(resource.RUSAGE_SELF)
    spent = int(usage.ru_utime + usage.ru_stime)
    for name, key in (("RLIMIT_CPU", "cpuSeconds"), ("RLIMIT_FSIZE", "fileBytes"), ("RLIMIT_NOFILE", "openFiles")):
        value = limits.get(key)
        if value and key == "cpuSeconds":
            value = spent + value
        limit = getattr(resource, name, None)
        if not value or limit is None:
            continue
        try:
            soft, hard = resource.getrlimit(limit)
            capped = value if hard == resource.RLIM_INFINITY else min(value, hard)
            resource.setrlimit(limit, (capped, hard))
        except (ValueError, OSError):
            pass

# Kernel state. One request per stdin line; everything here survives between
# requests until the host restarts the process (idle, timeout, new read roots):
# the program's own variables, and every input loaded so far (dfs / texts merge).
_S = {"glb": None, "texts": {}, "dfs": {}, "refs": {}, "headers": {}, "ambiguous": {},
      "prepared": False, "hooked": False, "calls": 0}
# Names the host provides; everything else in the globals is the program's.
_PRELOADED = {"__name__", "__builtins__", "rows", "columns", "file_text", "fileText", "texts", "df", "dfs",
              "row_refs", "workbook_bytes", "pd", "np", "json", "data", "OUT_DIR", "PLOT_DIR", "plt",
              "read_document", "WORKSPACE", "os", "result"}

${PYTHON_REQUEST_RUNNER}

def _analysis_line(exc, code):
    # Walk the traceback frames directly: linecache/traceback formatting would
    # open library sources under the audit hook.
    tb, line = exc.__traceback__, None
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == "<analysis>":
            line = tb.tb_lineno
        tb = tb.tb_next
    if line is None:
        return ""
    lines = code.splitlines()
    text = lines[line - 1].strip()[:120] if 0 < line <= len(lines) else ""
    return " (line %d: %s; output printed before it is in logs)" % (line, text) if text else " (line %d)" % line

def _cwd():
    try:
        return os.getcwd()
    except OSError:
        return None

def _state():
    glb = _S["glb"] or {}
    variables = [k for k, v in glb.items()
                 if k not in _PRELOADED and not k.startswith("_") and not callable(v) and type(v).__name__ != "module"]
    return {"calls": _S["calls"], "texts": list(_S["texts"])[:60], "frames": list(_S["dfs"])[:60], "variables": variables[:40]}

def _serve():
    # One request per host line until the host closes stdin (or stops the process). A read_document reply
    # is consumed inside the request that asked for it, never here.
    while True:
        line = _host_line()
        if not line:
            return
        try:
            spec = json.loads(line)
        except ValueError:
            continue
        _S["calls"] += 1
        try:
            envelope = _main(spec)
        except Exception as exc:
            # Host-side preparation failed (not the program): report it, keep serving.
            envelope = {"ok": False, "logs": [], "error": "%s: %s (while preparing the sandbox)" % (type(exc).__name__, exc)}
        envelope["state"] = _state()
        sys.__stdout__.write(json.dumps(envelope) + "\n")
        sys.__stdout__.flush()

_serve()
`;
