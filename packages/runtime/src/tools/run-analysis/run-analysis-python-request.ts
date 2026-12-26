/**
 * One request of the harness in Python (`_main`): prepare the loaded inputs,
 * answer a call without code with an overview, else run the program.
 */
export const PYTHON_REQUEST_RUNNER = String.raw`def _main(spec):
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
                "error": "%s: %s%s.%s %s" % (type(exc).__name__, exc, where, hint, _AVAILABLE)}`;
