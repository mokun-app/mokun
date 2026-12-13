import { HARNESS_HOST_LINE } from "./run-analysis-host-channel.js";
import { PYTHON_FIGURE_READER } from "./run-analysis-python-numeric.js";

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
_ALLOWED = set(json.loads(os.environ["MOKUN_PY_ALLOWLIST"]))
_real_import = builtins.__import__

_BLOCKED_AUDIT_EVENTS = {
    "os.chdir", "os.chmod", "os.chown", "os.system", "os.truncate", "os.utime", "subprocess.Popen"
}
_BLOCKED_AUDIT_PREFIXES = ("socket.", "ctypes.", "os.spawn", "os.posix_spawn", "os.exec", "os.fork")
# Path-shaped events. Reads may reach the interpreter's own tree (stdlib +
# site-packages: pandas/numpy lazily import submodules on first use and
# every module load fires "open"), the workspace and the chat's granted
# folders (MOKUN_PY_READ_ROOTS), and the output dir. Writes reach only the
# output dir.
_PATH_EVENTS = {"open", "os.listdir", "os.scandir"}
_OUT_DIR_EVENTS = {"os.mkdir", "os.remove", "os.rename", "os.rmdir"}
_INTERPRETER_ROOT = os.path.join(sys.prefix, "")

def _real_dir(path):
    return os.path.join(os.path.realpath(path), "")

# The ONE writable location: the host-owned staging dir. The host moves what
# lands here into the workspace after the run (data files -> artifacts/data,
# images -> artifacts/charts), checkpointed — the program never writes the
# workspace itself.
_OUT_DIR = os.environ.get("MOKUN_PY_OUT_DIR", "")
if _OUT_DIR:
    _OUT_DIR = _real_dir(_OUT_DIR)
_READ_ROOTS = tuple(_real_dir(root) for root in json.loads(os.environ.get("MOKUN_PY_READ_ROOTS", "[]")) if root)
# System data the stdlib reads on its own (zoneinfo's TZPATH, the local zone):
# public reference data, never user files. Realpath'd — /etc is /private/etc
# on macOS.
_SYSTEM_READ_ROOTS = tuple(
    _real_dir(path) for path in ("/usr/share/zoneinfo", "/usr/lib/zoneinfo", "/usr/share/lib/zoneinfo", "/etc/zoneinfo")
    if os.path.isdir(path)
)
_SYSTEM_READ_FILES = tuple(os.path.realpath(path) for path in ("/etc/localtime",) if os.path.exists(path))
# Deliverable formats have one owner each: the deliverable tools render them
# from a data file (from: "<file>.csv"), with QA, templates and lineage. The
# sandbox writes the data; a hand-built workbook or page would skip all that.
_RENDERED_EXT = {".xlsx", ".xlsm", ".docx", ".pptx", ".html", ".htm"}
_OUT_EXT = {".csv", ".tsv", ".json", ".jsonl", ".ndjson", ".txt", ".md", ".yaml", ".yml", ".xml",
            ".png", ".jpg", ".jpeg", ".svg", ".pdf", ".webp"}

def _as_path(target):
    if isinstance(target, bytes):
        target = target.decode("utf-8", "surrogateescape")
    if target is None:
        target = "."
    if not isinstance(target, str):
        return None
    try:
        return os.path.realpath(target)
    except Exception:
        return None

def _under(real, roots):
    return real is not None and any(real == root[:-1] or real.startswith(root) for root in roots)

def _in_interpreter_tree(target):
    real = _as_path(target)
    # realpath first: a symlink inside the tree pointing at user data
    # resolves outside and stays denied.
    return real is not None and real.startswith(_INTERPRETER_ROOT) and os.path.exists(real)

def _in_out_dir(target):
    return bool(_OUT_DIR) and _under(_as_path(target), (_OUT_DIR,))

def _readable(target):
    real = _as_path(target)
    return (
        _in_interpreter_tree(target) or _in_out_dir(target) or _under(real, _READ_ROOTS)
        or _under(real, _SYSTEM_READ_ROOTS) or real in _SYSTEM_READ_FILES
    )

def _check_write(target, mode):
    if not _in_out_dir(target):
        raise PermissionError(
            "open(..., '%s') may write only into OUT_DIR — open(os.path.join(OUT_DIR, \"name.csv\"), \"w\") "
            "or df.to_csv(os.path.join(OUT_DIR, \"name.csv\")); the host saves it into the workspace "
            "(data -> artifacts/data, images -> artifacts/charts). Or assign the table to result and pass output_file." % mode
        )
    ext = os.path.splitext(str(target))[1].lower()
    if ext in _RENDERED_EXT:
        raise PermissionError(
            "%s files are rendered by the deliverable tools, not written by the sandbox — write the table to "
            "os.path.join(OUT_DIR, \"name.csv\") and pass that file as from to the deliverable." % ext
        )
    if ext not in _OUT_EXT:
        raise PermissionError("OUT_DIR keeps data and image files (%s), not %s" % (", ".join(sorted(_OUT_EXT)), ext or "files without an extension"))

def _deny_host_io(event, args):
    if event.startswith(_BLOCKED_AUDIT_PREFIXES) or event in _BLOCKED_AUDIT_EVENTS:
        raise PermissionError("%s is not available in the analysis sandbox" % event)
    if event in _OUT_DIR_EVENTS:
        # mkdir/remove/rename/rmdir: only inside the output dir (both ends of a rename).
        if all(_in_out_dir(arg) for arg in args[:2 if event == "os.rename" else 1]):
            return
        raise PermissionError("%s is available only inside OUT_DIR" % event)
    if event == "sqlite3.connect":
        database = args[0] if args else ""
        if database in ("", ":memory:", b":memory:") or _in_out_dir(database):
            return
        raise PermissionError("sqlite3 works in memory (sqlite3.connect(\":memory:\")) or on a file in OUT_DIR")
    if event in _PATH_EVENTS:
        target = args[0] if args else None
        if event == "open":
            # builtin open: (path, "w", flags); os.open: (path, None, flags).
            mode = args[1] if len(args) > 1 else None
            flags = args[2] if len(args) > 2 else 0
            writes = (isinstance(mode, str) and any(c in mode for c in "wax+")) or (
                isinstance(flags, int) and flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC)
            )
            if writes:
                _check_write(target, mode if isinstance(mode, str) else "os.open")
                return
        if _readable(target):
            return
        folder = os.path.dirname(str(target)) if event == "open" else str(target)
        raise PermissionError(
            "%s(%r) is outside the workspace and the chat's granted folders. To read there, call run_analysis "
            "again with read: [%r] — the user is asked to approve the folder (relative paths start at the "
            "working folder when one is attached; artifacts/ files are under WORKSPACE)" % (event, target, folder)
        )

def _guard(name, globals=None, locals=None, fromlist=(), level=0):
    # Only the submitted program is held to the allowlist: an import made by
    # a library module (email -> quopri, bs4 -> soupsieve, pandas -> its
    # submodules) carries that module's globals and resolves normally. The
    # boundary itself is the audit hook and the OS sandbox, not this list.
    if level and level > 0:
        return _real_import(name, globals, locals, fromlist, level)
    if not isinstance(globals, dict) or globals.get("__name__") != "__analysis__":
        return _real_import(name, globals, locals, fromlist, level)
    root = name.split(".")[0]
    if root in _ALLOWED or root.startswith("_"):
        return _real_import(name, globals, locals, fromlist, level)
    raise ImportError(
        "import of '%s' is not available in the analysis sandbox — allowed: %s"
        % (root, ", ".join(sorted(_ALLOWED)))
    )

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

def _main(spec):
    rows, columns = spec.get("rows"), spec.get("columns")
    loaded = rows is not None or bool(spec.get("tables")) or bool(spec.get("texts"))
    # texts: input name -> decoded text. file_text is the only text, or every
    # text joined under "## name" headings (joinAnalysisTexts, mirrored).
    texts = spec.get("texts") or {}
    file_text = spec.get("fileText")
    if file_text is None and texts:
        file_text = (next(iter(texts.values())) if len(texts) == 1
                     else "\n\n".join("## %s\n%s" % (name, text) for name, text in texts.items()))
    # mimetypes reads the system's mime.types on first use (openpyxl, email):
    # load it now, before the audit hook, instead of opening /etc mid-run.
    if not _S["prepared"]:
        import mimetypes
        mimetypes.init()
    # Host-side data prep runs with the native importer — the guard exists for
    # model-authored code (installed below, just around exec), not for pandas.
    df = None
    pd = np = None
    try:
        import pandas as pd
        import numpy as np
    except ImportError:
        pass
    ambiguous_by_frame = {}
    if rows is not None and pd is not None:
        ambiguous_by_frame[spec.get("dfName")] = []
        df = _coerce(pd.DataFrame(rows, columns=columns or None), pd, ambiguous_by_frame[spec.get("dfName")])
    # Named frames: every sheet / document table (dfs[name]) with its per-row
    # source refs; df is the frame when there is exactly one.
    tables = spec.get("tables") or []
    dfs = {}
    refs_by_frame = {}
    headers = {}
    if pd is not None:
        for table in tables:
            ambiguous_by_frame[table["name"]] = []
            frame = _coerce(pd.DataFrame(table.get("rows") or [], columns=table.get("columns") or None), pd, ambiguous_by_frame[table["name"]])
            frame.attrs["source"] = table["name"]
            dfs[table["name"]] = frame
            refs_by_frame[table["name"]] = list(table.get("refs") or [])
            if table.get("headerRow") is not None:
                headers[table["name"]] = table["headerRow"]
        if df is not None and spec.get("dfName"):
            df.attrs["source"] = spec["dfName"]
            dfs[spec["dfName"]] = df
        if df is None and len(dfs) == 1:
            df = next(iter(dfs.values()))
            rows = _clean(df.to_dict(orient="records"))
    # Inputs merge into the kernel state: a later call sees what an earlier one loaded.
    _S["texts"].update(texts)
    _S["dfs"].update(dfs)
    _S["refs"].update(refs_by_frame)
    _S["headers"].update(headers)
    _S["ambiguous"].update(ambiguous_by_frame)
    texts, dfs, refs_by_frame, headers, ambiguous_by_frame = (
        _S["texts"], _S["dfs"], _S["refs"], _S["headers"], _S["ambiguous"])
    def row_refs(frame, source=None):
        """Source ref (file#Sheet!A5:F5) of each row of a loaded frame or a
        filtered/sorted slice of it — call before aggregating."""
        name = source or getattr(frame, "attrs", {}).get("source")
        if name is None and len(refs_by_frame) == 1:
            name = next(iter(refs_by_frame))
        refs = refs_by_frame.get(name) or []
        out = []
        for label in frame.index:
            try:
                position = int(label)
            except (TypeError, ValueError):
                position = -1
            out.append(refs[position] if 0 <= position < len(refs) else None)
        return out
    workbooks = spec.get("workbooks") or {}
    if workbooks:
        # Host prep: openpyxl + base64 load before the import guard exists.
        import base64
        try:
            import openpyxl  # noqa: F401  (model code imports it via sys.modules)
        except ImportError:
            pass
    def workbook_bytes(name=None):
        """Read-only workbook bytes for openpyxl.load_workbook(workbook_bytes(), data_only=False)."""
        key = name if name is not None else (next(iter(workbooks)) if len(workbooks) == 1 else None)
        if key not in workbooks:
            raise KeyError("no workbook %r — available: %s" % (key, ", ".join(workbooks) or "none (pass an .xlsx input)"))
        return io.BytesIO(base64.b64decode(workbooks[key]))
    if df is not None:
        columns = list(df.columns)
    data = None
    if file_text is not None:
        try:
            data = json.loads(file_text)
        except (ValueError, TypeError):
            pass
    # Plot channel: matplotlib is pre-imported lazily (host prep runs with the
    # native importer) so a model that calls plt.* gets it without paying an
    # import that the allowlist would reject mid-exec. Agg is forced: the
    # sandbox has no display server. OUT_DIR is where savefig lands.
    plot_dir = spec.get("outDir") or ""
    plt = None
    if plot_dir and _OUT_DIR:
        try:
            os.makedirs(plot_dir, exist_ok=True)
        except Exception:
            plot_dir = ""
        if plot_dir:
            try:
                import matplotlib
                matplotlib.use("Agg", force=True)
                import matplotlib.pyplot as plt
            except ImportError:
                plt = None
        if plt is not None:
            # The font cache under MPLCONFIGDIR is persistent and host-owned;
            # only host prep (no audit hook yet) may write it. A cached entry
            # for a since-removed font would make findfont rebuild mid-run,
            # where the write is denied and every later run rebuilds again —
            # refresh it here instead, as matplotlib's own findfont would.
            try:
                from matplotlib import font_manager as _fm
                _mgr = _fm.fontManager
                if any(not os.path.isfile(f.fname) for f in _mgr.ttflist + _mgr.afmlist):
                    vars(_mgr).update(vars(_fm._load_fontmanager(try_read_cache=False)))
            except Exception:
                pass
    _S["prepared"] = True
    code = spec["code"] if isinstance(spec.get("code"), str) else os.environ.get("MOKUN_PY_CODE", "")
    if not code.strip():
        if len(dfs) > 1:
            # Several frames: a compact card per frame (names are the dfs keys),
            # cards for the first few only — 16 multi-table PDFs once made an
            # 81k-character overview the conversation could not take.
            profile = {"frames": {}, "frameCount": len(dfs)}
            names = list(dfs.keys())
            if len(names) > _OVERVIEW_FRAME_CARDS:
                profile["moreFrames"] = {name: len(dfs[name]) for name in names[_OVERVIEW_FRAME_CARDS:_OVERVIEW_FRAME_CARDS + 80]}
                profile["note"] = ("%d frames; cards for the first %d, the rest as name: rows. "
                                   "Look at one with code, e.g. result = dfs[\"<name>\"].head()" % (len(dfs), _OVERVIEW_FRAME_CARDS))
            for name in names[:_OVERVIEW_FRAME_CARDS]:
                frame = dfs[name]
                card = {"rows": len(frame), "columns": [str(c) for c in frame.columns][:40],
                        "dtypes": {str(k): str(v) for k, v in list(frame.dtypes.items())[:40]},
                        "sample": _clean(frame.head(3).to_dict(orient="records"))}
                if name in headers:
                    card["headerRow"] = headers[name]
                if refs_by_frame.get(name):
                    card["firstRowRef"] = refs_by_frame[name][0]
                if ambiguous_by_frame.get(name):
                    card["ambiguousNumberColumns"] = ambiguous_by_frame[name]
                profile["frames"][name] = card
            profile["use"] = ("In code, dfs[\"<name>\"] holds each table above, already parsed (delimiter, header row, "
                              "decimal commas); use it instead of reading the file again.")
        else:
            profile = {"rowCount": len(df) if df is not None else (len(rows) if rows is not None else None),
                       "columns": columns or [], "sample": rows[:5] if rows is not None else None}
            if df is not None:
                profile["dtypes"] = {str(k): str(v) for k, v in df.dtypes.items()}
                profile["sample"] = _clean(df.head(5).to_dict(orient="records"))
                numeric = df.select_dtypes(include="number")
                profile["numericSummary"] = _clean(numeric.agg(["count", "sum", "min", "max", "mean"]).to_dict()) if len(numeric.columns) else {}
                only = next(iter(dfs)) if len(dfs) == 1 else None
                if only in headers:
                    profile["headerRow"] = headers[only]
                if only and refs_by_frame.get(only):
                    profile["firstRowRef"] = refs_by_frame[only][0]
                profile["use"] = ("In code, df%s holds this table, already parsed (delimiter, header row, decimal commas); "
                                  "use it instead of reading the file again." % (" (also dfs[\"%s\"])" % only if only else ""))
                ambiguous = [c for cols in ambiguous_by_frame.values() for c in cols]
                if ambiguous:
                    profile["ambiguousNumberColumns"] = ambiguous
                    profile["note"] = ("Columns %s hold values like 13.800 (13800 with German thousands dots, 13.8 in English); "
                                       "they stay text - convert explicitly, e.g. pd.to_numeric(df[c].str.replace('.', '', regex=False))." % ", ".join(ambiguous))
        if file_text is not None and (df is None or spec.get("textFirst")):
            if isinstance(data, dict):
                profile["keys"] = list(data.keys())
            profile["textPreview"] = file_text[:2000]
            profile["textCharacters"] = len(file_text)
        if len(texts) > 1:
            # One entry per input: texts[name] holds that input's full text.
            profile["texts"] = {name: len(text) for name, text in texts.items()}
        return {"ok": True, "result": profile, "logs": []}
    fresh = {
        "__name__": "__analysis__",
        "rows": rows,
        "columns": columns,
        "file_text": file_text,
        "fileText": file_text,
        "texts": texts,
        # file/path belong to the outer tool arguments. Python receives the
        # selected content through df/rows/columns/file_text instead.
        "df": df,
        "dfs": dfs,
        "row_refs": row_refs,
        "workbook_bytes": workbook_bytes,
        "pd": pd,
        "np": np,
        "json": json,
        "data": data,
        # OUT_DIR is the only writable location (host-owned staging; data
        # files -> artifacts/data, images -> artifacts/charts). PLOT_DIR is
        # the same dir under the name the plot idiom has always used.
        "OUT_DIR": plot_dir or None,
        "PLOT_DIR": plot_dir or None,
        "plt": plt,
        "read_document": read_document,
        # The workspace root (artifacts/data, artifacts/scripts live there);
        # the working directory is the chat's working folder when one exists.
        "WORKSPACE": os.environ.get("MOKUN_PY_WORKSPACE") or _cwd(),
        "os": __import__("os"),
    }
    if _S["glb"] is None:
        _S["glb"] = {}
    glb = _S["glb"]
    for key, value in fresh.items():
        # A call that loads nothing keeps the previous call's df / file_text.
        if not loaded and key in ("rows", "columns", "file_text", "fileText", "df", "data", "workbook_bytes") and key in glb:
            continue
        glb[key] = value
    glb.pop("result", None)
    logs = []
    buf = io.StringIO()
    try:
        # The import guard scopes to model-authored code only: pandas/numpy's
        # own dependency graphs import freely during host prep; user code is
        # held to the allowlist while its exec block runs.
        builtins.__import__ = _guard
        # CPython audit hooks are enforced below Python-level globals and cannot
        # be removed by the submitted program. Imports/dataframe construction
        # have already completed; model code gets computation, not host I/O.
        _apply_limits(json.loads(os.environ.get("MOKUN_PY_LIMITS", "{}")))
        if not _S["hooked"]:
            sys.addaudithook(_deny_host_io)
            _S["hooked"] = True
        try:
            with contextlib.redirect_stdout(buf):
                tree = ast.parse(code, filename="<analysis>", mode="exec")
                # Notebook-style expressions work without a ceremonial result assignment.
                if tree.body and isinstance(tree.body[-1], ast.Expr):
                    last = tree.body.pop()
                    exec(compile(tree, "<analysis>", "exec"), glb)
                    value = eval(compile(ast.Expression(last.value), "<analysis>", "eval"), glb)
                    # A trailing print(...) is output, not a None answer.
                    printed = (isinstance(last.value, ast.Call) and isinstance(last.value.func, ast.Name)
                               and last.value.func.id == "print")
                    if "result" not in glb and not (printed and value is None):
                        glb["result"] = value
                else:
                    exec(compile(tree, "<analysis>", "exec"), glb)
        finally:
            builtins.__import__ = _real_import
        logs = buf.getvalue().splitlines()[-50:]
        if "result" not in glb and logs:
            # Print-only programs answer with what they printed (mirrored in JS).
            return {"ok": True, "result": "\n".join(logs), "logs": logs}
        if "result" not in glb:
            return {"ok": False, "logs": logs,
                    "error": "The program did not set 'result' — assign the answer to a variable named result "
                             "(print output only lands in logs). " + _AVAILABLE}
        return {"ok": True, "result": _clean(glb["result"]), "logs": logs}
    except SyntaxError as exc:
        logs = buf.getvalue().splitlines()[-50:]
        return {"ok": False, "logs": logs, "error": "SyntaxError: %s" % exc}
    except ImportError as exc:
        return {"ok": False, "logs": logs, "error": str(exc)}
    except SystemExit:
        logs = buf.getvalue().splitlines()[-50:]
        return {"ok": False, "logs": logs,
                "error": "exit() ends nothing here — assign the answer to result (the sandbox keeps running)."}
    except NameError as exc:
        logs = buf.getvalue().splitlines()[-50:]
        # Variables persist between calls of this chat — unless the sandbox
        # restarted (idle, timeout, new folder); state in the result lists them.
        return {"ok": False, "logs": logs,
                "error": "NameError: %s%s — not defined in this sandbox session (it keeps variables between calls "
                         "until it restarts; the state field of each result lists them). %s Assign the answer to result."
                        % (exc, _analysis_line(exc, code), _AVAILABLE)}
    except PermissionError as exc:
        # Raised by the audit hook itself: the message already carries the
        # precise remedy. "Recreate preparation steps" would be actively
        # wrong here — preparation succeeded; the sandbox denied the I/O.
        logs = buf.getvalue().splitlines()[-50:]
        return {"ok": False, "logs": logs, "error": str(exc) + _analysis_line(exc, code)}
    except Exception as exc:
        logs = buf.getvalue().splitlines()[-50:]
        # Name the failing line of the submitted program: a crash after a long
        # computation (an export, a json.dumps at the end) must not read like
        # the whole analysis failed — logs carry what ran before it.
        where = _analysis_line(exc, code)
        hint = (" result is serialized by the host (dates, numpy and DataFrames included) — "
                "assign it to result instead of calling json.dumps."
                if "JSON serializable" in str(exc) else
                " Relative paths start at %s (the working folder when one is attached); artifacts/ files are under WORKSPACE." % _cwd()
                if isinstance(exc, FileNotFoundError) else "")
        return {"ok": False, "logs": logs,
                "error": "%s: %s%s.%s %s" % (type(exc).__name__, exc, where, hint, _AVAILABLE)}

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
