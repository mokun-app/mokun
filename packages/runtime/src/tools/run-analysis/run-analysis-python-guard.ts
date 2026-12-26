/**
 * The harness's sandbox rules in Python: what the audit hook lets the program
 * read and write, and which modules it may import.
 */
export const PYTHON_SANDBOX_GUARD = String.raw`_ALLOWED = set(json.loads(os.environ["MOKUN_PY_ALLOWLIST"]))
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
    )`;
